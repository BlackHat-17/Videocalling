"""
Network Quality Agent — rule-based + LLM quality profile recommendation.
Implements Requirement 15.
"""
from __future__ import annotations
import json, logging
import psycopg2
import redis as redis_lib
from typing import Any
from llm.llama_client import llama_client
from config import settings

logger = logging.getLogger(__name__)

_redis_client = None

def _get_redis():
    global _redis_client
    if _redis_client is None:
        _redis_client = redis_lib.from_url(settings.REDIS_URL, decode_responses=True)
    return _redis_client


class NetworkQualityAgent:
    """Decision table + LLM for WebRTC quality profile recommendation."""

    PROFILES = ['720p', '480p', '360p', '180p']

    def _apply_rules(self, packet_loss: float, rtt: float, jitter: float) -> str:
        if packet_loss > 15 or jitter > 100:
            return '180p'
        if packet_loss > 10 or rtt > 400:
            return '360p'
        if packet_loss > 5 or rtt > 300:
            return '480p'
        return '720p'

    def _compute_score(self, packet_loss: float, rtt: float, jitter: float, bitrate: float) -> float:
        score = 100.0
        score -= packet_loss * 0.30
        score -= (rtt / 10.0) * 0.25
        score -= (jitter / 5.0) * 0.25
        bitrate_penalty = max(0.0, (1000.0 - bitrate) / 1000.0) * 20.0
        score -= bitrate_penalty * 0.20
        return max(0.0, min(100.0, score))

    async def analyze(self, stats: dict) -> dict:
        packet_loss = float(stats.get('packet_loss', stats.get('packetLoss', 0)))
        rtt = float(stats.get('rtt', 0))
        jitter = float(stats.get('jitter', 0))
        bitrate = float(stats.get('bitrate', stats.get('available_bitrate', 0)))
        frame_drop_rate = float(stats.get('frame_drop_rate', stats.get('frameDropRate', 0)))

        score = self._compute_score(packet_loss, rtt, jitter, bitrate)
        profile = self._apply_rules(packet_loss, rtt, jitter)
        reason = f"Rules: loss={packet_loss:.1f}% rtt={rtt:.0f}ms jitter={jitter:.0f}ms score={score:.1f}"

        # LLaMA for borderline / edge cases (score 40-70)
        if 40.0 <= score <= 70.0:
            try:
                messages = [
                    {"role": "system", "content": "You are a network quality analyst. Recommend a video quality profile (720p/480p/360p/180p). Return JSON: {\"profile\": \"...\", \"reason\": \"...\"}. No other text."},
                    {"role": "user", "content": f"packet_loss={packet_loss}% rtt={rtt}ms jitter={jitter}ms bitrate={bitrate}kbps score={score:.1f}. Rule says {profile}. Confirm or adjust."}
                ]
                resp = await llama_client.chat(messages)
                text = resp.get("message", {}).get("content", "")
                s, e = text.find("{"), text.rfind("}") + 1
                if s >= 0 and e > s:
                    parsed = json.loads(text[s:e])
                    if parsed.get("profile") in self.PROFILES:
                        profile = parsed["profile"]
                        reason = parsed.get("reason", reason) + " [LLM]"
            except Exception as exc:
                logger.warning("LLM network analysis skipped: %s", exc)

        return {"profile": profile, "reason": reason, "score": round(score, 2)}

    async def run(self, payload: dict, session_id: str) -> dict:
        stats = payload.get("stats", payload)
        participant_id = payload.get("participantId", payload.get("participant_id"))

        # 30-second cooldown per participant
        cooldown_active = False
        if participant_id:
            r = _get_redis()
            cooldown_key = f"quality_cooldown:{participant_id}"
            try:
                if r.get(cooldown_key):
                    cooldown_active = True
                else:
                    r.set(cooldown_key, "1", ex=30)
            except Exception as exc:
                logger.warning("Redis cooldown check failed: %s", exc)

        result = await self.analyze(stats)

        # Persist quality event
        packet_loss = float(stats.get('packet_loss', stats.get('packetLoss', 0)))
        rtt = float(stats.get('rtt', 0))
        jitter = float(stats.get('jitter', 0))
        bitrate = float(stats.get('bitrate', 0))
        frame_drop = float(stats.get('frame_drop_rate', stats.get('frameDropRate', 0)))
        try:
            conn = psycopg2.connect(settings.DATABASE_URL)
            with conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "INSERT INTO network_quality_events (session_id, participant_id, packet_loss_pct, rtt_ms, jitter_ms, bitrate_kbps, frame_drop_rate, quality_score, quality_profile, recommendation) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                        (session_id, participant_id, packet_loss, rtt, jitter, bitrate, frame_drop, result["score"], result["profile"], result["reason"])
                    )
            conn.close()
        except Exception as exc:
            logger.error("Failed to persist network quality event: %s", exc)

        result["agent"] = "network_agent"
        result["content"] = f"Quality: {result['profile']} (score={result['score']})"
        result["confidence"] = result["score"] / 100.0
        result["cooldown_active"] = cooldown_active
        return result


network_quality_agent = NetworkQualityAgent()

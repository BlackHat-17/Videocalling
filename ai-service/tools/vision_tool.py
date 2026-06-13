"""
VisionTool — YOLOv8 object/fault detection + LLaMA interpretation.

Implements Requirement 11: vision analysis of image/video frames to detect
objects, faults, and indicators using YOLOv8, with natural-language
interpretation via LLaMA 3.2 3B.
"""
from __future__ import annotations

import base64
import logging
from typing import Any

import cv2
import numpy as np
from ultralytics import YOLO

from llm.llama_client import llama_client
from tools.base_tool import BaseTool

logger = logging.getLogger(__name__)


class VisionTool(BaseTool):
    """YOLOv8-based vision analysis tool.

    Preprocesses the input image (denoise + CLAHE contrast enhancement),
    runs YOLOv8n inference, classifies detections as faults or regular
    objects, and uses LLaMA 3.2 3B to produce a natural-language
    interpretation in a technical-support context.
    """

    # Class-level singleton so the model is loaded once per process
    _model: YOLO | None = None

    # ── BaseTool interface ──────────────────────────────────────────────

    @property
    def name(self) -> str:
        return "vision_tool"

    @property
    def description(self) -> str:
        return (
            "Analyze an image or video frame for objects, faults, and indicators "
            "using YOLOv8. Returns detected objects, fault indicators, bounding "
            "boxes, overall confidence, and a natural-language interpretation."
        )

    @property
    def input_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "image_data": {
                    "type": "string",
                    "description": "Base64-encoded image (JPEG or PNG)",
                },
                "analysis_type": {
                    "type": "string",
                    "enum": ["object_detection", "fault_detection", "full"],
                    "default": "full",
                    "description": "Scope of analysis to perform",
                },
            },
            "required": ["image_data"],
        }

    @property
    def output_schema(self) -> dict:
        return {
            "type": "object",
            "properties": {
                "detected_objects": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string"},
                            "confidence": {"type": "number"},
                        },
                    },
                },
                "detected_faults": {
                    "type": "array",
                    "items": {"type": "object"},
                },
                "confidence": {"type": "number"},
                "interpretation": {"type": "string"},
                "bounding_boxes": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "class": {"type": "string"},
                            "x1": {"type": "number"},
                            "y1": {"type": "number"},
                            "x2": {"type": "number"},
                            "y2": {"type": "number"},
                            "confidence": {"type": "number"},
                        },
                    },
                },
            },
        }

    # ── Private helpers ─────────────────────────────────────────────────

    def _get_model(self) -> YOLO:
        """Return (loading once) the YOLOv8n model."""
        if self.__class__._model is None:
            logger.info("Loading YOLOv8n model …")
            self.__class__._model = YOLO("yolov8n.pt")
            logger.info("YOLOv8n model loaded")
        return self.__class__._model

    def _preprocess(self, image_bytes: bytes) -> np.ndarray:
        """Decode, denoise, and apply CLAHE contrast enhancement to *image_bytes*.

        Raises:
            ValueError: if the bytes cannot be decoded as an image.
        """
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Could not decode image — invalid or unsupported format")

        # Fast non-local means denoising (colour)
        img = cv2.fastNlMeansDenoisingColored(img, None, 10, 10, 7, 21)

        # CLAHE contrast enhancement on the L channel in LAB colour space
        lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
        l_ch = clahe.apply(l_ch)
        img = cv2.merge((l_ch, a_ch, b_ch))
        img = cv2.cvtColor(img, cv2.COLOR_LAB2BGR)

        return img

    # ── Main execution ──────────────────────────────────────────────────

    async def execute(self, params: dict) -> dict:
        """Run the full vision pipeline on the provided base64 image.

        Steps:
        1. Decode the base64 image.
        2. Pre-process (denoise + CLAHE).
        3. Run YOLOv8n inference (confidence threshold 0.7).
        4. Classify fault-related detections.
        5. Ask LLaMA 3.2 3B for a natural-language interpretation.
        6. Return structured results.
        """
        image_data: str = params["image_data"]
        try:
            image_bytes = base64.b64decode(image_data)
        except Exception as exc:
            logger.error("Base64 decode failed: %s", exc)
            return _empty_result(f"Base64 decode error: {exc}")

        # --- Preprocessing ---
        try:
            img = self._preprocess(image_bytes)
        except Exception as exc:
            logger.error("Image preprocessing failed: %s", exc)
            return _empty_result(f"Preprocessing failed: {exc}")

        # --- YOLOv8 inference ---
        model = self._get_model()
        try:
            results = model(img, conf=0.7, verbose=False)
        except Exception as exc:
            logger.error("YOLOv8 inference failed: %s", exc)
            return _empty_result(f"Inference failed: {exc}")

        detected_objects: list[dict] = []
        bounding_boxes: list[dict] = []

        for r in results:
            for box in r.boxes:
                conf = float(box.conf[0])
                if conf < 0.7:
                    continue
                cls_name: str = model.names[int(box.cls[0])]
                detected_objects.append({"name": cls_name, "confidence": round(conf, 3)})
                x1, y1, x2, y2 = (float(v) for v in box.xyxy[0])
                bounding_boxes.append(
                    {
                        "class": cls_name,
                        "x1": x1,
                        "y1": y1,
                        "x2": x2,
                        "y2": y2,
                        "confidence": round(conf, 3),
                    }
                )

        # --- Fault classification ---
        # Objects whose names contain any fault-related keyword are escalated
        # as detected faults for the support context.
        fault_keywords = {"red", "warning", "error", "damage", "broken", "smoke"}
        detected_faults = [
            obj
            for obj in detected_objects
            if any(kw in obj["name"].lower() for kw in fault_keywords)
        ]

        # --- LLaMA interpretation ---
        interpretation = ""
        if detected_objects:
            objects_str = ", ".join(
                f"{o['name']} ({o['confidence']:.0%})" for o in detected_objects
            )
            messages = [
                {
                    "role": "system",
                    "content": (
                        "You are a technical support vision assistant. "
                        "Interpret detected objects in a support context concisely."
                    ),
                },
                {
                    "role": "user",
                    "content": (
                        f"Detected objects: {objects_str}. "
                        "Briefly explain what this suggests about the customer's technical issue."
                    ),
                },
            ]
            try:
                response = await llama_client.chat(messages)
                interpretation = response.get("message", {}).get("content", "")
            except Exception as exc:
                logger.error("LLaMA interpretation error: %s", exc)
                interpretation = f"Detected: {objects_str}"
        else:
            interpretation = "No objects detected above the confidence threshold."

        avg_conf = (
            sum(o["confidence"] for o in detected_objects) / len(detected_objects)
            if detected_objects
            else 0.0
        )

        return {
            "detected_objects": detected_objects,
            "detected_faults": detected_faults,
            "confidence": round(avg_conf, 3),
            "interpretation": interpretation,
            "bounding_boxes": bounding_boxes,
        }


# ── Helpers ──────────────────────────────────────────────────────────────

def _empty_result(reason: str) -> dict:
    """Return a zero-result payload with an error message."""
    return {
        "detected_objects": [],
        "detected_faults": [],
        "confidence": 0.0,
        "interpretation": reason,
        "bounding_boxes": [],
    }

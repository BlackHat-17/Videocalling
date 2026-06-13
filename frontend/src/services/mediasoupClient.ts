import * as mediasoupClient from 'mediasoup-client';
import type { Socket } from 'socket.io-client';

export async function loadDevice(rtpCapabilities: object): Promise<mediasoupClient.Device> {
  const device = new mediasoupClient.Device();
  await device.load({
    routerRtpCapabilities: rtpCapabilities as mediasoupClient.types.RtpCapabilities,
  });
  return device;
}

export async function createSendTransport(
  device: mediasoupClient.Device,
  socket: Socket,
  sessionId: string
): Promise<mediasoupClient.types.Transport> {
  const { params } = await new Promise<any>((resolve, reject) => {
    socket.emit('sfu:create-transport', { sessionId, direction: 'send' }, (res: any) => {
      if (res.error) reject(new Error(res.error));
      else resolve(res);
    });
  });

  const transport = device.createSendTransport(params.params);

  transport.on('connect', ({ dtlsParameters }, callback, errback) => {
    socket.emit(
      'sfu:connect-transport',
      { transportId: transport.id, dtlsParameters },
      (res: any) => {
        if (res?.error) errback(new Error(res.error));
        else callback();
      }
    );
  });

  transport.on('produce', ({ kind, rtpParameters, appData }, callback, errback) => {
    socket.emit(
      'sfu:produce',
      { sessionId, transportId: transport.id, kind, rtpParameters, appData },
      (res: any) => {
        if (res?.error) errback(new Error(res.error));
        else callback({ id: res.producerId });
      }
    );
  });

  return transport;
}

export async function createRecvTransport(
  device: mediasoupClient.Device,
  socket: Socket,
  sessionId: string
): Promise<mediasoupClient.types.Transport> {
  const { params } = await new Promise<any>((resolve, reject) => {
    socket.emit('sfu:create-transport', { sessionId, direction: 'recv' }, (res: any) => {
      if (res.error) reject(new Error(res.error));
      else resolve(res);
    });
  });

  const transport = device.createRecvTransport(params.params);

  transport.on('connect', ({ dtlsParameters }, callback, errback) => {
    socket.emit(
      'sfu:connect-transport',
      { transportId: transport.id, dtlsParameters },
      (res: any) => {
        if (res?.error) errback(new Error(res.error));
        else callback();
      }
    );
  });

  return transport;
}

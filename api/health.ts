interface ServerlessReq {
  headers?: Record<string, string | string[] | undefined>;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  json: (body: unknown) => void;
}

export default function handler(req: ServerlessReq, res: ServerlessRes) {
  const uaHeader = req.headers?.['user-agent'];
  const ua = Array.isArray(uaHeader) ? uaHeader.join(' ') : uaHeader || '';
  const deviceType = /Mobile|Android|iPhone/.test(ua)
    ? 'Mobile'
    : /iPad|Tablet/.test(ua)
      ? 'Tablet'
      : 'Desktop';

  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    device: {
      browser: 'Web Browser',
      os: 'Cloud',
      deviceType,
    },
  });
}

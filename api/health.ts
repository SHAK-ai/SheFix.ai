type ResponseLike = {
  status: (code: number) => ResponseLike;
  json: (body: unknown) => void;
};

export default function handler(req: { method?: string }, res: ResponseLike): void {
  if (req.method !== 'GET') {
    res.status(405).json({ status: 'method_not_allowed', message: 'GET required' });
    return;
  }
  const palId = process.env.TAVUS_PAL_ID?.trim() ?? '';
  const faceId = process.env.TAVUS_FACE_ID?.trim() ?? '';
  res.status(200).json({
    status: 'ok',
    service: 'shefix-multi-agent',
    tavus: {
      apiKeyConfigured: Boolean(process.env.TAVUS_API_KEY?.trim()),
      palIdFormatValid: /^p[A-Za-z0-9_-]{5,127}$/.test(palId),
      faceIdFormatValid: /^r[A-Za-z0-9_-]{5,127}$/.test(faceId),
    },
  });
}

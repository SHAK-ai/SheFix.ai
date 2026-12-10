type ResponseLike = {
  status: (code: number) => ResponseLike;
  json: (body: unknown) => void;
};

export default function handler(req: { method?: string }, res: ResponseLike): void {
  if (req.method !== 'GET') {
    res.status(405).json({ status: 'method_not_allowed', message: 'GET required' });
    return;
  }
  res.status(200).json({ status: 'ok', service: 'shefix-multi-agent' });
}

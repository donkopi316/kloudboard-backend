


export function extractAccessToken(req: any): string | undefined {
  const authHeader = req.headers?.authorization;
  return authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : undefined;
}

export async function fetchActiveUsers(): Promise<number> {
  try {
    const response = await fetch('/api/active-users')
    const data = (await response.json().catch(() => ({}))) as { count?: number }
    return typeof data.count === 'number' ? data.count : 1
  } catch {
    return 1
  }
}

export const AGENT_BUSY_MESSAGE = 'The study assistant is currently busy. Please try again later'

const BUSY_PATTERN = /high demand|overloaded|resource exhausted|capacity|rate limit|too many requests|temporarily unavailable|try again later|timed out|timeout|\b429\b|\b503\b|\b504\b|your agent is currently busy/i
const TECHNICAL_PATTERN = /request failed|internal server|supabase|gemini|googleapis|api key|network|fetch|http \d|status \d|ai service|service error|server error|could not|failed|error/i

/** Turns provider and transport errors into calm, study-app language. */
export function friendlyStudyMessage(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  if (!message || BUSY_PATTERN.test(message)) return BUSY_PATTERN.test(message) ? AGENT_BUSY_MESSAGE : fallback
  return TECHNICAL_PATTERN.test(message) ? fallback : message
}

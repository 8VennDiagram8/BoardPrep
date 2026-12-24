const QUOTES = [
  'Small steps every day become big results over time.',
  'Discipline is choosing what you want most over what you want now.',
  'The expert in anything was once a beginner.',
  'Success is the sum of small efforts repeated day in and day out.',
  'You do not have to be great to start, but you have to start to be great.',
  'Focus on being productive instead of busy.',
  'Every question you answer is one less surprise on exam day.',
  'Believe you can and you are halfway there.',
  'The secret of getting ahead is getting started.',
  'It always seems impossible until it is done.',
  'Your future self is watching you right now through your habits.',
  'Progress, not perfection.',
  'Study today so you can celebrate tomorrow.',
  'Consistency beats intensity when the goal is mastery.',
  'The harder the preparation, the easier the performance.',
  'Learning never exhausts the mind.',
  'Do not wait for inspiration. Discipline will do.',
  'A little every day beats a lot once in a while.',
  'Confidence is built one solved problem at a time.',
  'Make today count toward the goal you are working toward.',
]

export interface DailyQuote {
  text: string
}

export function dailyQuote(): DailyQuote {
  const now = new Date()
  const start = new Date(now.getFullYear(), 0, 0)
  const dayOfYear = Math.floor((now.getTime() - start.getTime()) / 86_400_000)
  return { text: QUOTES[dayOfYear % QUOTES.length] }
}

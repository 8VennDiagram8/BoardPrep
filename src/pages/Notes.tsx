import { Link } from 'react-router-dom'
import { EmptyState, PageHeader } from '../components/ui'
import { useApp } from '../context/AppContext'
import { NotesPanel } from './QuestionBankExtras'

export function Notes() {
  const { isGuest } = useApp()

  if (isGuest) {
    return (
      <EmptyState
        icon="🔒"
        title="Notes are unavailable in guest mode"
        description="Guests can browse programs and topics. Create an account to fetch and build study notes."
        action={<Link to="/auth" className="btn btn-primary">Sign in or create an account</Link>}
      />
    )
  }

  return (
    <div>
      <PageHeader
        eyebrow="Study notes"
        title="Notes"
        description="Fetch concepts, formulas and explanations from the question bank, verify them, then build cards with text, equation and image blocks."
      />
      <NotesPanel />
    </div>
  )
}

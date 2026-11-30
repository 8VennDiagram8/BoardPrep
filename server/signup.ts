import { createClient } from '@supabase/supabase-js'
import { sendEmail, verificationEmail, type EmailSender } from './brevo.ts'

export interface SignupInput {
  email: string
  password: string
  name: string
  programId: string
  redirectTo: string
}

export interface SignupEnv {
  supabaseUrl: string
  serviceRoleKey: string
  brevoApiKey: string
  sender: EmailSender
}

/** Creates the user in Supabase and emails a verification link through Brevo. */
export async function sendSignupVerification(input: SignupInput, env: SignupEnv): Promise<void> {
  const admin = createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data, error } = await admin.auth.admin.generateLink({
    type: 'signup',
    email: input.email,
    password: input.password,
    options: { data: { display_name: input.name, program_id: input.programId } },
  })

  if (error) throw error
  const hashedToken = data.properties?.hashed_token
  if (!hashedToken) throw new Error('Could not create a verification link.')

  const link = `${input.redirectTo}?token_hash=${encodeURIComponent(hashedToken)}&type=signup`

  try {
    await sendEmail(
      {
        to: input.email,
        toName: input.name,
        subject: 'Verify your Studdi account',
        html: verificationEmail(input.name, link),
      },
      env.brevoApiKey,
      env.sender,
    )
  } catch (cause) {
    // Don't leave an unverified orphan account if delivery fails.
    if (data.user?.id) await admin.auth.admin.deleteUser(data.user.id)
    throw cause
  }
}

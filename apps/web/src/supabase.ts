import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
// Lu avant createClient, qui efface le fragment de l’URL.
const fragment = new URLSearchParams(location.hash.slice(1))
export const recoveryLink = fragment.get('type') === 'recovery'
export const failedLink = fragment.has('error_code')

export const supabase = url && key?.startsWith('sb_publishable_')
  ? createClient(url, key)
  : null

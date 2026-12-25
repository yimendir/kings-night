import { createClient } from '@supabase/supabase-js'

// Public client values. The anon key is meant to ship in the browser: every table is locked
// behind RLS and the app only talks to the party_* functions, which need the party code.
export const SUPABASE_URL = 'https://jhmlqzcnuwjwtuoditch.supabase.co'
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpobWxxemNudXdqd3R1b2RpdGNoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NjUzNDIsImV4cCI6MjExMjI0MTM0Mn0.LfbAOcetSSMGwUdvkaUh_fEK5wR-zyJAd4o5bsjaSzw'

export const PHOTO_BUCKET = 'party-photos'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  realtime: { params: { eventsPerSecond: 20 } },
})

/** Public URL of a file in the media bucket (the recap video). */
export function mediaUrl(path) {
  return `${SUPABASE_URL}/storage/v1/object/public/party-media/${path}`
}

/** Public URL of an uploaded photo (`path` comes from a photo row). */
export function photoUrl(path) {
  return `${SUPABASE_URL}/storage/v1/object/public/${PHOTO_BUCKET}/${path}`
}

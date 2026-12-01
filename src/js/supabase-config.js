import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || 'https://rgflyosfmzccxoqdibks.supabase.co').trim();
const supabaseKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_RSI-G4HxrOmwaC0GpL9i2w_guOqGL-P').trim();

export const supabase = createClient(supabaseUrl, supabaseKey);
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://okapujrbtgtsoqoxrhfp.supabase.co';

const SUPABASE_KEY = 'sb_publishable_5o67c27Wwax0uaD9zkxGNA_oLZqJAex';

export const db = createClient(
    SUPABASE_URL,
    SUPABASE_KEY,
    {
        auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
        }
    }
);

-- Local development only: lets the GoTrue container (stand-in for Voroa Auth) log in.
alter role supabase_auth_admin with login password 'postgres';

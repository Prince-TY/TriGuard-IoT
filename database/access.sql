
-- =====================================
-- FIREGUARD ACCESS REQUESTS
-- =====================================

create table if not exists public.access_requests (
    id uuid primary key default gen_random_uuid(),

    status text not null default 'pending'
        check (
            status in (
                'pending',
                'approved',
                'denied',
                'expired'
            )
        ),

    user_agent text,

    requested_at timestamptz not null default now(),

    reviewed_at timestamptz,

    expires_at timestamptz not null
        default (now() + interval '30 minutes')
);

create index if not exists access_requests_status_time
on public.access_requests(status, requested_at desc);

alter table public.access_requests
enable row level security;

-- No public or authenticated policies.
-- Access will be managed through the protected Cloudflare Worker.

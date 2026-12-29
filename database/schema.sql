create extension if not exists pgcrypto;

-- =====================================
-- 1. DEVICES
-- =====================================

create table if not exists public.devices (

    id text primary key,

    owner_id uuid not null
        references auth.users(id)
        on delete cascade,

    device_key_hash text not null,

    created_at timestamptz
        not null default now()
);


-- =====================================
-- 2. DEVICE SETTINGS
-- =====================================

create table if not exists public.device_settings (

    device_id text primary key
        references public.devices(id)
        on delete cascade,

    fan_mode text not null default 'AUTO'
        check (
            fan_mode in (
                'AUTO',
                'MANUAL_ON',
                'MANUAL_OFF'
            )
        ),

    monitoring boolean not null default true,

    updated_at timestamptz
        not null default now()
);


-- =====================================
-- 3. SENSOR READINGS
-- =====================================

create table if not exists public.readings (

    id bigint generated always as identity
        primary key,

    device_id text not null
        references public.devices(id)
        on delete cascade,

    temperature real,

    humidity real,

    gas_raw integer,

    flame boolean not null default false,

    gas_alarm boolean not null default false,

    temperature_alarm boolean not null default false,

    sensor_fault boolean not null default false,

    fan boolean not null default false,

    pump boolean not null default false,

    buzzer boolean not null default false,

    red_led boolean not null default false,

    green_led boolean not null default false,

    fan_mode text not null default 'AUTO',

    created_at timestamptz
        not null default now()
);


-- =====================================
-- 4. ALERTS
-- =====================================

create table if not exists public.alerts (

    id bigint generated always as identity
        primary key,

    device_id text not null
        references public.devices(id)
        on delete cascade,

    type text not null
        check (
            type in (
                'fire',
                'gas',
                'temperature',
                'sensor'
            )
        ),

    message text not null,

    created_at timestamptz
        not null default now()
);


-- =====================================
-- 5. INDEXES
-- =====================================

create index if not exists readings_device_time
on public.readings(device_id, created_at desc);

create index if not exists alerts_device_time
on public.alerts(device_id, created_at desc);


-- =====================================
-- 6. ROW LEVEL SECURITY
-- =====================================

alter table public.devices
enable row level security;

alter table public.device_settings
enable row level security;

alter table public.readings
enable row level security;

alter table public.alerts
enable row level security;


-- USERS CAN READ THEIR OWN DEVICES

create policy "read own devices"
on public.devices
for select
to authenticated
using (
    owner_id = auth.uid()
);


-- USERS CAN READ THEIR DEVICE SETTINGS

create policy "read own settings"
on public.device_settings
for select
to authenticated
using (
    exists (
        select 1
        from public.devices d
        where d.id = device_settings.device_id
        and d.owner_id = auth.uid()
    )
);


-- USERS CAN UPDATE THEIR DEVICE SETTINGS

create policy "update own settings"
on public.device_settings
for update
to authenticated
using (
    exists (
        select 1
        from public.devices d
        where d.id = device_settings.device_id
        and d.owner_id = auth.uid()
    )
)
with check (
    exists (
        select 1
        from public.devices d
        where d.id = device_settings.device_id
        and d.owner_id = auth.uid()
    )
);


-- USERS CAN READ THEIR SENSOR HISTORY

create policy "read own readings"
on public.readings
for select
to authenticated
using (
    exists (
        select 1
        from public.devices d
        where d.id = readings.device_id
        and d.owner_id = auth.uid()
    )
);


-- USERS CAN READ THEIR ALERTS

create policy "read own alerts"
on public.alerts
for select
to authenticated
using (
    exists (
        select 1
        from public.devices d
        where d.id = alerts.device_id
        and d.owner_id = auth.uid()
    )
);


-- =====================================
-- 7. ESP32 TELEMETRY FUNCTION
-- =====================================
-- This function verifies the device secret,
-- saves readings, records new alerts,
-- and returns the latest requested settings.

create or replace function public.device_telemetry(

    p_device_id text,

    p_device_key text,

    p_data jsonb

)

returns jsonb

language plpgsql

security definer

set search_path = public, extensions

as $$

declare

    previous_reading public.readings%rowtype;

    settings public.device_settings%rowtype;

    fire_now boolean;

    gas_now boolean;

    temp_now boolean;

    fault_now boolean;

begin

    -- VERIFY DEVICE PASSWORD

    if not exists (

        select 1

        from public.devices d

        where d.id = p_device_id

        and d.device_key_hash =
            crypt(p_device_key, d.device_key_hash)

    ) then

        raise exception 'Invalid device credentials';

    end if;


    fire_now :=
        coalesce((p_data->>'flame')::boolean, false);

    gas_now :=
        coalesce((p_data->>'gas_alarm')::boolean, false);

    temp_now :=
        coalesce(
            (p_data->>'temperature_alarm')::boolean,
            false
        );

    fault_now :=
        coalesce(
            (p_data->>'sensor_fault')::boolean,
            false
        );


    -- GET PREVIOUS READING

    select *

    into previous_reading

    from public.readings

    where device_id = p_device_id

    order by created_at desc

    limit 1;


    -- SAVE NEW READING

    insert into public.readings (

        device_id,

        temperature,

        humidity,

        gas_raw,

        flame,

        gas_alarm,

        temperature_alarm,

        sensor_fault,

        fan,

        pump,

        buzzer,

        red_led,

        green_led,

        fan_mode

    )

    values (

        p_device_id,

        (p_data->>'temperature')::real,

        (p_data->>'humidity')::real,

        (p_data->>'gas_raw')::integer,

        fire_now,

        gas_now,

        temp_now,

        fault_now,

        coalesce((p_data->>'fan')::boolean, false),

        coalesce((p_data->>'pump')::boolean, false),

        coalesce((p_data->>'buzzer')::boolean, false),

        coalesce((p_data->>'red_led')::boolean, false),

        coalesce((p_data->>'green_led')::boolean, false),

        coalesce(p_data->>'fan_mode', 'AUTO')

    );


    -- RECORD NEW FIRE ALERT

    if fire_now and not coalesce(
        previous_reading.flame,
        false
    ) then

        insert into public.alerts(
            device_id, type, message
        )

        values (
            p_device_id,
            'fire',
            'Flame detected by ESP32.'
        );

    end if;


    -- RECORD NEW GAS ALERT

    if gas_now and not coalesce(
        previous_reading.gas_alarm,
        false
    ) then

        insert into public.alerts(
            device_id, type, message
        )

        values (
            p_device_id,
            'gas',
            'Elevated smoke or combustible-gas indication.'
        );

    end if;


    -- RECORD HIGH TEMPERATURE

    if temp_now and not coalesce(
        previous_reading.temperature_alarm,
        false
    ) then

        insert into public.alerts(
            device_id, type, message
        )

        values (
            p_device_id,
            'temperature',
            'Temperature exceeded the configured local limit.'
        );

    end if;


    -- RECORD SENSOR FAILURE

    if fault_now and not coalesce(
        previous_reading.sensor_fault,
        false
    ) then

        insert into public.alerts(
            device_id, type, message
        )

        values (
            p_device_id,
            'sensor',
            'A required sensor reading is unavailable.'
        );

    end if;


    -- GET REMOTE SETTINGS

    select *

    into settings

    from public.device_settings

    where device_id = p_device_id;


    return jsonb_build_object(

        'success', true,

        'fan_mode', coalesce(
            settings.fan_mode,
            'AUTO'
        ),

        'monitoring', coalesce(
            settings.monitoring,
            true
        )

    );

end;

$$;


-- ONLY WORKER SERVICE ROLE MAY CALL THIS FUNCTION

revoke all on function
public.device_telemetry(text, text, jsonb)
from public;

revoke all on function
public.device_telemetry(text, text, jsonb)
from anon, authenticated;

grant execute on function
public.device_telemetry(text, text, jsonb)
to service_role;
-- TransMi LIVE · aprender de los trasbordos de todos (anónimo). Lo aplica el dueño (ver supabase/LEEME-avisos.md).
-- Cada fila es UN trasbordo hecho por alguien que siguió un viaje con «Ayudar a mejorar el mapa» encendido: parada donde se bajó, parada
-- donde subió al siguiente bus, segundos que caminó y a qué lado salió. Sin persona, teléfono, coordenadas ni hora (solo el día, para
-- borrar lo viejo). RLS encendido y SIN políticas: solo la función `viajes` (llave de servicio) lee y escribe.
create table if not exists public.trasbordos_observados (
  id bigint generated always as identity primary key,
  bajada text not null check (char_length(bajada) between 1 and 64),
  subida text not null check (char_length(subida) between 1 and 64),
  segundos smallint check (segundos between 5 and 900),
  lado smallint check (lado in (-1, 1)),                 -- +1 derecha (hacia donde iba el bus), −1 izquierda
  dia date not null default current_date,
  check (segundos is not null or lado is not null)
);
create index if not exists trasbordos_observados_dia on public.trasbordos_observados (dia);
alter table public.trasbordos_observados enable row level security;

-- Lo que se publica: por par de paradas, de los últimos 90 días, la mediana de la caminata (resiste a unos pocos datos raros o falsos)
-- y cuántos salieron a cada lado. La app usa una caminata solo con ≥5 datos y un lado solo si ≥5 y ≥75 % coinciden (`learnedTransferOf`).
create or replace view public.aprendizaje_trasbordos as
select bajada as a, subida as b,
       count(segundos)::int as n,
       round(percentile_cont(0.5) within group (order by segundos))::int as w,
       count(*) filter (where lado = 1)::int as r,
       count(*) filter (where lado = -1)::int as l
from public.trasbordos_observados
where dia >= current_date - 90
group by bajada, subida;
-- La vista respeta los permisos de quien la consulta (sin esto Supabase la marca «Security Definer» y la llave pública de la app podría leerla
-- por la API). Solo la función `viajes` (llave de servicio) la lee.
alter view public.aprendizaje_trasbordos set (security_invoker = true);
revoke all on public.aprendizaje_trasbordos from anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('trasbordos-90d', '23 4 * * *', $q$delete from public.trasbordos_observados where dia < current_date - 90$q$);
  end if;
end $$;

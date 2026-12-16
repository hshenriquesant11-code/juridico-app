-- 1. Lembretes internos, sem envio.
select cron.schedule('neka-personal-deadlines','*/15 * * * *','select public.prepare_personal_deadlines()');

-- O agendamento externo opcional está em avisos-entrega.sql.

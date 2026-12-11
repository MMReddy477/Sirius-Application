create or replace function public.save_apartment_settings_and_apply_rate_to_all_flats(
  p_apartment_id uuid,
  p_name text,
  p_location text,
  p_monthly_rate_paise bigint,
  p_effective_from date,
  p_auto_create_monthly_bills boolean,
  p_financial_year_start date,
  p_notification_preferences jsonb,
  p_whatsapp_reminders_enabled boolean,
  p_whatsapp_reminder_days smallint,
  p_whatsapp_include_pending_flats boolean,
  p_approval_workflow_enabled boolean
) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.has_apartment_role(p_apartment_id, array['super_admin','admin','treasurer']) then
    raise exception 'Not authorized to update apartment settings.';
  end if;

  perform public.save_apartment_settings(
    p_apartment_id,
    p_name,
    p_location,
    p_monthly_rate_paise,
    p_effective_from,
    p_auto_create_monthly_bills,
    p_financial_year_start,
    p_notification_preferences,
    p_whatsapp_reminders_enabled,
    p_whatsapp_reminder_days,
    p_whatsapp_include_pending_flats,
    p_approval_workflow_enabled
  );

  update public.apartment_flats
  set monthly_rate_paise = null
  where apartment_id = p_apartment_id;

  insert into public.apartment_flat_maintenance_rate_history (
    apartment_id, flat_id, effective_month, monthly_rate_paise, created_by
  )
  select flat.apartment_id, flat.id, p_effective_from, p_monthly_rate_paise, (select auth.uid())
  from public.apartment_flats flat
  where flat.apartment_id = p_apartment_id
  on conflict (flat_id, effective_month) do update set
    monthly_rate_paise = excluded.monthly_rate_paise,
    created_by = excluded.created_by,
    created_at = now();
end;
$$;

revoke all on function public.save_apartment_settings_and_apply_rate_to_all_flats(
  uuid, text, text, bigint, date, boolean, date, jsonb, boolean, smallint, boolean, boolean
) from public, anon;
grant execute on function public.save_apartment_settings_and_apply_rate_to_all_flats(
  uuid, text, text, bigint, date, boolean, date, jsonb, boolean, smallint, boolean, boolean
) to authenticated;

create or replace function public.recalculate_examination_result_positions(p_examination_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.examinations
  where id = p_examination_id
  for update;

  with ranked_results as (
    select
      result.id,
      rank() over (order by result.overall_total desc)::integer as competition_position
    from public.examination_results result
    where result.examination_id = p_examination_id
      and result.individual_test is not null
      and result.group_work is not null
      and result.class_test is not null
      and result.project is not null
      and result.examination_mark is not null
      and result.overall_total is not null
  )
  update public.examination_results result
  set position = ranked_results.competition_position
  from ranked_results
  where result.id = ranked_results.id
    and result.position is distinct from ranked_results.competition_position;

  update public.examination_results result
  set position = null
  where result.examination_id = p_examination_id
    and result.position is not null
    and (
      result.individual_test is null
      or result.group_work is null
      or result.class_test is null
      or result.project is null
      or result.examination_mark is null
      or result.overall_total is null
    );
end;
$$;

do $$
declare
  target_examination_id uuid;
begin
  for target_examination_id in
    select distinct examination_id from public.examination_results
  loop
    perform public.recalculate_examination_result_positions(target_examination_id);
  end loop;
end;
$$;

-- Run with psql -v ON_ERROR_STOP=1 -v fixtures='<approved scores JSON>'
-- -v ticket='<UUID>'. Run after importing the validated sporting facts.
-- The stable fixture file is src/laminas/archivo.json.
select astra.publish_archive(0, :'ticket'::uuid, 'Publicación del archivo deportivo validado',
  :'fixtures'::jsonb, (
    select jsonb_agg(jsonb_build_object(
      'context',f.context,'game',f.game,'pj',f.pj,'g',f.g,'a',f.a,'s',f.s,'m',f.m,'partial',f.partial
    ) order by f.game,f.context)
    from astra.fact f join astra.history h using(context)
    where h.source='archive' and h.edition='Primera edición'
  )
);

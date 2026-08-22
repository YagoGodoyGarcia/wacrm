-- Vertical baseline for the Aposta Nacional operating funnel.
-- Existing pipelines are preserved; stages are added only when absent.
DO $$
DECLARE
  account_row RECORD;
  owner_id UUID;
  v_pipeline_id UUID;
  stage_names TEXT[] := ARRAY[
    'Cliente Vip',
    'Novos Clientes',
    'Cliente Diário',
    'Apostador Abaixo de R$100',
    'Federal',
    'Cliente VIP Cassino',
    'Cliente VIP JB',
    '10 dias sem Depósito',
    '20 a 30 dias sem depósito'
  ];
  stage_name TEXT;
  stage_position INTEGER;
BEGIN
  FOR account_row IN
    SELECT id FROM accounts WHERE lower(name) LIKE '%aposta nacional%'
  LOOP
    SELECT p.user_id INTO owner_id
    FROM profiles p
    WHERE p.account_id = account_row.id
      AND p.account_role IN ('owner', 'admin')
    ORDER BY CASE WHEN p.account_role = 'owner' THEN 0 ELSE 1 END
    LIMIT 1;

    IF owner_id IS NULL THEN
      CONTINUE;
    END IF;

    SELECT p.id INTO v_pipeline_id
    FROM pipelines p
    WHERE p.account_id = account_row.id
      AND lower(p.name) = 'aposta nacional'
    LIMIT 1;

    IF v_pipeline_id IS NULL THEN
      INSERT INTO pipelines (user_id, account_id, name)
      VALUES (owner_id, account_row.id, 'Aposta Nacional')
      RETURNING id INTO v_pipeline_id;
    END IF;

    FOR stage_position IN 1..array_length(stage_names, 1)
    LOOP
      stage_name := stage_names[stage_position];
      IF NOT EXISTS (
        SELECT 1 FROM pipeline_stages ps
        WHERE ps.pipeline_id = v_pipeline_id AND ps.name = stage_name
      ) THEN
        INSERT INTO pipeline_stages (pipeline_id, name, position, color)
        VALUES (
          v_pipeline_id,
          stage_name,
          stage_position - 1,
          CASE stage_position
            WHEN 1 THEN '#3b82f6'
            WHEN 2 THEN '#22c55e'
            WHEN 3 THEN '#14b8a6'
            WHEN 4 THEN '#f59e0b'
            WHEN 5 THEN '#8b5cf6'
            WHEN 6 THEN '#ec4899'
            WHEN 7 THEN '#ef4444'
            WHEN 8 THEN '#f97316'
            ELSE '#64748b'
          END
        );
      END IF;
    END LOOP;
  END LOOP;
END $$;

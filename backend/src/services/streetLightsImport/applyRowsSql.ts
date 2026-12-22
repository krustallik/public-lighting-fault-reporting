import { COORDINATE_TOLERANCE_DEGREES } from '../../domain/inventoryIdentity.js';

/**
 * Applies up to $4 waiting rows of one batch in a single statement: finds the lamps, inserts and moves them,
 * writes the audit, marks the rows and adds up the batch. Only the worker that holds token $2 may do it.
 */
export const APPLY_ROWS_SQL = `
WITH selected AS MATERIALIZED (
  SELECT b.id AS batch_id, b.worker_token, b.uploaded_by_admin_id, b.uploaded_by_username_snapshot, b.update_existing,
         r.id AS row_id, r.payload
    FROM import_batches b
    JOIN import_batch_rows r ON r.batch_id = b.id
   WHERE b.id = $1 AND b.status = 'processing' AND b.worker_token = $2 AND r.outcome = 'pending'
   ORDER BY r.source_row_number
   LIMIT $4
   FOR UPDATE OF b, r SKIP LOCKED
), existing AS MATERIALIZED (
  SELECT s.batch_id, s.row_id, s.worker_token, s.uploaded_by_admin_id, s.uploaded_by_username_snapshot,
         s.update_existing, s.payload, p.id AS point_id, p.inventory_number, p.geom,
         ST_X(p.geom)::double precision AS longitude, ST_Y(p.geom)::double precision AS latitude,
         (abs(ST_X(p.geom) - (s.payload->>'longitude')::double precision) <= ${COORDINATE_TOLERANCE_DEGREES}
           AND abs(ST_Y(p.geom) - (s.payload->>'latitude')::double precision) <= ${COORDINATE_TOLERANCE_DEGREES}) AS same_position
    FROM selected s
    JOIN light_points p ON p.inventory_number COLLATE "C" = (s.payload->>'inventory_number') COLLATE "C"
   FOR UPDATE OF p
), inserted AS (
  INSERT INTO light_points (inventory_number, geom)
  SELECT s.payload->>'inventory_number',
         ST_SetSRID(ST_MakePoint((s.payload->>'longitude')::double precision, (s.payload->>'latitude')::double precision), 4326)
    FROM selected s
   WHERE NOT EXISTS (SELECT 1 FROM existing e WHERE e.row_id = s.row_id)
  RETURNING id, inventory_number, ST_X(geom)::double precision AS longitude,
            ST_Y(geom)::double precision AS latitude
), updated AS (
  UPDATE light_points p
     SET geom = ST_SetSRID(ST_MakePoint((e.payload->>'longitude')::double precision, (e.payload->>'latitude')::double precision), 4326),
         updated_at = NOW()
    FROM existing e
   WHERE p.id = e.point_id AND e.update_existing AND NOT e.same_position
  RETURNING p.id, p.inventory_number, ST_X(p.geom)::double precision AS longitude,
            ST_Y(p.geom)::double precision AS latitude
), audit AS (
  INSERT INTO inventory_audit_events
    (actor_admin_id, actor_username_snapshot, entity_id_snapshot, inventory_number_snapshot, action, import_batch_id, changed_fields)
  SELECT s.uploaded_by_admin_id, s.uploaded_by_username_snapshot, c.id, c.inventory_number, 'create', s.batch_id,
         jsonb_strip_nulls(jsonb_build_object(
           'inventory_number', jsonb_build_object('before', NULL::text, 'after', c.inventory_number),
           'longitude', jsonb_build_object('before', NULL::double precision, 'after', c.longitude),
           'latitude', jsonb_build_object('before', NULL::double precision, 'after', c.latitude)))
    FROM inserted c
    JOIN selected s ON c.inventory_number = s.payload->>'inventory_number'
  UNION ALL
  SELECT e.uploaded_by_admin_id, e.uploaded_by_username_snapshot, u.id, u.inventory_number, 'update', e.batch_id,
         jsonb_strip_nulls(jsonb_build_object(
           'longitude', CASE WHEN e.longitude IS DISTINCT FROM u.longitude THEN jsonb_build_object('before', e.longitude, 'after', u.longitude) END,
           'latitude', CASE WHEN e.latitude IS DISTINCT FROM u.latitude THEN jsonb_build_object('before', e.latitude, 'after', u.latitude) END))
    FROM updated u
    JOIN existing e ON e.point_id = u.id
  RETURNING id
), outcomes AS MATERIALIZED (
  SELECT s.batch_id, s.row_id, 'created'::text AS outcome, i.id AS entity_id, NULL::varchar AS reason_code, NULL::text AS safe_reason
    FROM selected s JOIN inserted i ON i.inventory_number = s.payload->>'inventory_number'
  UNION ALL
  SELECT e.batch_id, e.row_id, 'updated'::text, u.id, NULL::varchar, NULL::text
    FROM existing e JOIN updated u ON u.id = e.point_id
  UNION ALL
  SELECT e.batch_id, e.row_id,
         CASE WHEN e.same_position THEN 'unchanged' ELSE 'skipped' END::text,
         e.point_id,
         CASE WHEN e.same_position THEN NULL::varchar ELSE 'existing_update_disabled'::varchar END,
         CASE WHEN e.same_position THEN NULL::text ELSE 'Poloha sa líši, ale aktualizácia existujúcich bodov bola vypnutá'::text END
    FROM existing e
   WHERE NOT EXISTS (SELECT 1 FROM updated u WHERE u.id = e.point_id)
), marked AS (
  UPDATE import_batch_rows r
     SET outcome = o.outcome, entity_id = o.entity_id, reason_code = o.reason_code,
         safe_reason = o.safe_reason, payload = NULL, updated_at = NOW()
    FROM outcomes o
   WHERE r.id = o.row_id AND r.batch_id = o.batch_id AND r.outcome = 'pending'
  RETURNING r.batch_id, r.outcome
), counts AS (
  SELECT batch_id,
         COUNT(*) FILTER (WHERE outcome = 'created')::integer AS created,
         COUNT(*) FILTER (WHERE outcome = 'updated')::integer AS updated,
         COUNT(*) FILTER (WHERE outcome = 'unchanged')::integer AS unchanged,
         COUNT(*) FILTER (WHERE outcome = 'skipped')::integer AS skipped
    FROM marked
   GROUP BY batch_id
), batch_update AS (
  UPDATE import_batches b
     SET created_rows = b.created_rows + c.created,
         updated_rows = b.updated_rows + c.updated,
         unchanged_rows = b.unchanged_rows + c.unchanged,
         skipped_rows = b.skipped_rows + c.skipped,
         applied_rows = b.applied_rows + c.created + c.updated,
         successful_rows = b.successful_rows + c.created + c.updated + c.unchanged,
         lease_until = NOW() + ($3 * INTERVAL '1 second')
    FROM counts c
   WHERE b.id = c.batch_id AND b.status = 'processing' AND b.worker_token = $2
  RETURNING b.id
)
SELECT marked.outcome
  FROM marked
  CROSS JOIN (SELECT COUNT(*) FROM audit) audit_done
  CROSS JOIN (SELECT COUNT(*) FROM batch_update) batch_done
`;

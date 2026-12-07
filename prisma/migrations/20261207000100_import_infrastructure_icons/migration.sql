INSERT INTO "FloorIcon" ("id", "floorId", "storeId", "type", "name", "x", "y", "updatedAt")
SELECT marker.id, floor.id, store.id, marker.kind::"FloorIconType",
       marker.label, marker.x, marker.y, CURRENT_TIMESTAMP
FROM (VALUES
  ('infra-1-west', 1, 'TOILET', 'Туалет', 280, 429, 'toilet-west-floor-1'),
  ('infra-1-middle', 1, 'TOILET', 'Туалет', 621, 332, 'toilet-middle-floor-1'),
  ('infra-1-east', 1, 'TOILET', 'Туалет', 842, 346, 'toilet-east-floor-1'),
  ('infra-1-lift-1', 1, 'ELEVATOR', 'Лифт 1', 314, 382, 'lift-1-floor-1'),
  ('infra-1-lift-2', 1, 'ELEVATOR', 'Лифт 2', 782, 395, 'lift-2-floor-1'),
  ('infra-1-stairs-west', 1, 'STAIRS', 'Лестница', 177, 430, NULL),
  ('infra-1-stairs-middle', 1, 'STAIRS', 'Лестница', 520, 500, NULL),
  ('infra-1-stairs-east', 1, 'STAIRS', 'Лестница', 795, 486, NULL),
  ('infra-2-west', 2, 'TOILET', 'Туалет', 295, 440, 'toilet-west-floor-2'),
  ('infra-2-east', 2, 'TOILET', 'Туалет', 880, 335, 'toilet-east-floor-2'),
  ('infra-2-lift-1', 2, 'ELEVATOR', 'Лифт 1', 335, 384, 'lift-1-floor-2'),
  ('infra-2-lift-2', 2, 'ELEVATOR', 'Лифт 2', 825, 430, 'lift-2-floor-2'),
  ('infra-2-stairs-west', 2, 'STAIRS', 'Лестница', 188, 451, NULL),
  ('infra-2-stairs-east', 2, 'STAIRS', 'Лестница', 822, 519, NULL),
  ('infra-3-east', 3, 'TOILET', 'Туалет', 690, 200, 'toilet-east-floor-3'),
  ('infra-3-lift-2', 3, 'ELEVATOR', 'Лифт 2', 578, 325, 'lift-2-floor-3'),
  ('infra-3-stairs-east', 3, 'STAIRS', 'Лестница', 570, 555, NULL),
  ('infra-4-east', 4, 'TOILET', 'Туалет', 770, 90, 'toilet-east-floor-4'),
  ('infra-4-lift-2', 4, 'ELEVATOR', 'Лифт 2', 620, 302, 'lift-2-floor-4'),
  ('infra-4-stairs-east', 4, 'STAIRS', 'Лестница', 610, 540, NULL)
) AS marker(id, floor_number, kind, label, x, y, store_slug)
JOIN "Floor" floor ON floor.number = marker.floor_number
LEFT JOIN "Store" store ON store.slug = marker.store_slug AND store."floorId" = floor.id
ON CONFLICT ("id") DO NOTHING;

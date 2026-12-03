# FareFair data dictionary

Generated from `backend/db/001_schema.sql`. Composite keys are shown as separate primary-key columns; refer to the ERD for relationship cardinality.

## `cities`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `TEXT` | PRIMARY KEY |
| `display_name` | `TEXT` | NOT NULL |
| `province` | `TEXT` | NOT NULL DEFAULT '' |
| `region` | `TEXT` | NOT NULL DEFAULT '' |
| `status` | `city_status` | NOT NULL DEFAULT 'candidate' |
| `centro_label` | `TEXT` | NOT NULL DEFAULT '' |
| `center_lat` | `NUMERIC(9,6)` | NOT NULL CHECK (center_lat BETWEEN -90 AND 90) |
| `center_lng` | `NUMERIC(9,6)` | NOT NULL CHECK (center_lng BETWEEN -180 AND 180) |
| `timezone` | `TEXT` | NOT NULL DEFAULT 'Asia/Manila' |
| `is_focus` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

## `city_provenance`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `city_id` | `TEXT` | PRIMARY KEY REFERENCES cities(id) ON DELETE CASCADE |
| `provisional` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `source` | `TEXT` | NOT NULL DEFAULT '' |
| `last_verified` | `DATE` | — |
| `verified_by` | `TEXT` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

## `vehicle_types`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `TEXT` | PRIMARY KEY |
| `category` | `TEXT` | NOT NULL |
| `name` | `TEXT` | NOT NULL |
| `tag` | `TEXT` | NOT NULL DEFAULT '' |
| `description` | `TEXT` | NOT NULL DEFAULT '' |
| `icon` | `TEXT` | NOT NULL DEFAULT '' |
| `default_base_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (default_base_fare >= 0) |
| `default_base_distance_km` | `NUMERIC(7,2)` | NOT NULL CHECK (default_base_distance_km >= 0) |
| `default_per_km_rate` | `NUMERIC(10,2)` | NOT NULL CHECK (default_per_km_rate >= 0) |
| `default_min_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (default_min_fare >= 0) |
| `default_max_customary` | `NUMERIC(10,2)` | NOT NULL CHECK (default_max_customary >= 0) |
| `typical_capacity` | `SMALLINT` | NOT NULL CHECK (typical_capacity > 0) |
| `regulation_note` | `TEXT` | NOT NULL DEFAULT '' |
| `sort_order` | `SMALLINT` | NOT NULL DEFAULT 0 |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

## `discount_programs`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `code` | `TEXT` | PRIMARY KEY |
| `label` | `TEXT` | NOT NULL |
| `rate` | `NUMERIC(5,4)` | NOT NULL CHECK (rate BETWEEN 0 AND 1) |
| `legal_basis` | `TEXT` | NOT NULL DEFAULT '' |
| `description` | `TEXT` | NOT NULL DEFAULT '' |
| `is_active` | `BOOLEAN` | NOT NULL DEFAULT TRUE |

## `ordinances`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `external_id` | `TEXT` | NOT NULL |
| `slug` | `TEXT` | NOT NULL UNIQUE |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `title` | `TEXT` | NOT NULL |
| `municipality` | `TEXT` | NOT NULL DEFAULT '' |
| `ordinance_number` | `TEXT` | NOT NULL DEFAULT '' |
| `status` | `ordinance_status` | NOT NULL DEFAULT 'pending' |
| `date_enacted_label` | `TEXT` | NOT NULL DEFAULT '' |
| `date_enacted` | `DATE` | — |
| `effective_from` | `DATE` | — |
| `effective_to` | `DATE` | — |
| `summary` | `TEXT` | NOT NULL DEFAULT '' |
| `vehicle_applicability` | `TEXT` | NOT NULL DEFAULT '' |
| `base_fare` | `NUMERIC(10,2)` | CHECK (base_fare IS NULL OR base_fare >= 0) |
| `succeeding_km_rate` | `NUMERIC(10,2)` | CHECK (succeeding_km_rate IS NULL OR succeeding_km_rate >= 0) |
| `discount_terms` | `TEXT` | NOT NULL DEFAULT '' |
| `document_url` | `TEXT` | — |
| `document_sha256` | `TEXT` | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

**Table constraints:** `UNIQUE (city_id, external_id)`

## `ordinance_vehicle_applicability`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `ordinance_id` | `UUID` | NOT NULL REFERENCES ordinances(id) ON DELETE CASCADE |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE CASCADE |

**Table constraints:** `PRIMARY KEY (ordinance_id, vehicle_type_id)`

## `fare_policy_versions`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `version` | `INTEGER` | NOT NULL CHECK (version > 0) |
| `status` | `publication_status` | NOT NULL DEFAULT 'draft' |
| `discount_rate` | `NUMERIC(5,4)` | NOT NULL DEFAULT 0.20 CHECK (discount_rate BETWEEN 0 AND 1) |
| `customary_leeway_min` | `NUMERIC(5,4)` | NOT NULL DEFAULT 0.92 CHECK (customary_leeway_min > 0) |
| `customary_leeway_max` | `NUMERIC(5,4)` | NOT NULL DEFAULT 1.12 |
| `min_passengers` | `SMALLINT` | NOT NULL DEFAULT 1 CHECK (min_passengers >= 1) |
| `max_passengers` | `SMALLINT` | NOT NULL DEFAULT 6 |
| `pakyaw_seat_cap` | `SMALLINT` | NOT NULL DEFAULT 4 CHECK (pakyaw_seat_cap >= 1) |
| `effective_from` | `DATE` | — |
| `effective_to` | `DATE` | — |
| `ordinance_id` | `UUID` | REFERENCES ordinances(id) ON DELETE SET NULL |
| `notes` | `TEXT` | NOT NULL DEFAULT '' |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `activated_at` | `TIMESTAMPTZ` | — |

**Table constraints:** `UNIQUE (city_id, version)`; `CHECK (customary_leeway_max >= customary_leeway_min)`; `CHECK (max_passengers >= min_passengers)`

## `fare_matrix_versions`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `version` | `INTEGER` | NOT NULL CHECK (version > 0) |
| `status` | `publication_status` | NOT NULL DEFAULT 'draft' |
| `policy_version_id` | `UUID` | REFERENCES fare_policy_versions(id) ON DELETE SET NULL |
| `ordinance_id` | `UUID` | REFERENCES ordinances(id) ON DELETE SET NULL |
| `effective_from` | `DATE` | — |
| `effective_to` | `DATE` | — |
| `provisional` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `source` | `TEXT` | NOT NULL DEFAULT '' |
| `notes` | `TEXT` | NOT NULL DEFAULT '' |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `activated_at` | `TIMESTAMPTZ` | — |

**Table constraints:** `UNIQUE (city_id, version)`

## `fare_matrix_entries`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `matrix_version_id` | `UUID` | NOT NULL REFERENCES fare_matrix_versions(id) ON DELETE CASCADE |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE CASCADE |
| `ordinance_id` | `UUID` | REFERENCES ordinances(id) ON DELETE SET NULL |
| `active` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `base_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (base_fare >= 0) |
| `base_distance_km` | `NUMERIC(7,2)` | NOT NULL CHECK (base_distance_km >= 0) |
| `per_km_rate` | `NUMERIC(10,2)` | NOT NULL CHECK (per_km_rate >= 0) |
| `min_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (min_fare >= 0) |
| `max_customary` | `NUMERIC(10,2)` | NOT NULL CHECK (max_customary >= 0) |
| `typical_capacity` | `SMALLINT` | NOT NULL CHECK (typical_capacity > 0) |
| `regulation_matrix` | `TEXT` | NOT NULL DEFAULT '' |

**Table constraints:** `PRIMARY KEY (matrix_version_id, vehicle_type_id)`

## `fare_matrix_routes`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `matrix_version_id` | `UUID` | NOT NULL REFERENCES fare_matrix_versions(id) ON DELETE CASCADE |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE CASCADE |
| `row_number` | `SMALLINT` | NOT NULL CHECK (row_number > 0) |
| `from_label` | `TEXT` | NOT NULL |
| `to_label` | `TEXT` | NOT NULL |
| `via` | `TEXT` | NOT NULL DEFAULT '' |
| `regular_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (regular_fare >= 0) |
| `discounted_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (discounted_fare >= 0) |
| `remark` | `TEXT` | NOT NULL DEFAULT '' |
| `bidirectional` | `BOOLEAN` | NOT NULL DEFAULT TRUE |

**Table constraints:** `PRIMARY KEY (matrix_version_id, vehicle_type_id, row_number)`; `CHECK (discounted_fare <= regular_fare)`

## `fare_place_aliases`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `place_key` | `TEXT` | NOT NULL |
| `alias_key` | `TEXT` | NOT NULL |

**Table constraints:** `PRIMARY KEY (city_id, alias_key)`

## `city_demo_routes`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `origin_name` | `TEXT` | NOT NULL |
| `destination_name` | `TEXT` | NOT NULL |
| `distance_km` | `NUMERIC(7,2)` | NOT NULL CHECK (distance_km >= 0) |
| `is_primary` | `BOOLEAN` | NOT NULL DEFAULT TRUE |

## `city_corridor_points`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `seq` | `SMALLINT` | NOT NULL CHECK (seq >= 0) |
| `lat` | `NUMERIC(9,6)` | NOT NULL CHECK (lat BETWEEN -90 AND 90) |
| `lng` | `NUMERIC(9,6)` | NOT NULL CHECK (lng BETWEEN -180 AND 180) |

**Table constraints:** `PRIMARY KEY (city_id, seq)`

## `admin_users`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `email` | `TEXT` | NOT NULL |
| `display_name` | `TEXT` | NOT NULL |
| `role` | `admin_role` | NOT NULL DEFAULT 'viewer' |
| `password_hash` | `TEXT` | NOT NULL |
| `city_scope` | `TEXT[]` | NOT NULL DEFAULT '{}' |
| `is_active` | `BOOLEAN` | NOT NULL DEFAULT TRUE |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `last_login_at` | `TIMESTAMPTZ` | — |
| `failed_login_count` | `INTEGER` | NOT NULL DEFAULT 0 |
| `locked_until` | `TIMESTAMPTZ` | — |

## `admin_sessions`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `user_id` | `UUID` | NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE |
| `token_hash` | `TEXT` | NOT NULL UNIQUE |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL |
| `revoked_at` | `TIMESTAMPTZ` | — |

## `audit_events`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `occurred_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `actor_id` | `UUID` | REFERENCES admin_users(id) ON DELETE SET NULL |
| `actor_name` | `TEXT` | NOT NULL DEFAULT 'System' |
| `role` | `TEXT` | NOT NULL DEFAULT 'system' |
| `action` | `TEXT` | NOT NULL |
| `entity_type` | `TEXT` | NOT NULL DEFAULT '' |
| `entity_id` | `TEXT` | — |
| `city_id` | `TEXT` | REFERENCES cities(id) ON DELETE SET NULL |
| `detail` | `JSONB` | NOT NULL DEFAULT '{}'::jsonb |
| `before_data` | `JSONB` | — |
| `after_data` | `JSONB` | — |
| `reason` | `TEXT` | NOT NULL DEFAULT '' |

## `seed_artifacts`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE CASCADE |
| `matrix_version_id` | `UUID` | REFERENCES fare_matrix_versions(id) ON DELETE SET NULL |
| `ordinance_id` | `UUID` | REFERENCES ordinances(id) ON DELETE SET NULL |
| `version` | `INTEGER` | NOT NULL CHECK (version > 0) |
| `status` | `TEXT` | NOT NULL DEFAULT 'draft' |
| `sha256` | `TEXT` | NOT NULL |
| `payload` | `JSONB` | NOT NULL |
| `validation` | `JSONB` | NOT NULL DEFAULT '[]'::jsonb |
| `created_by` | `UUID` | REFERENCES admin_users(id) ON DELETE SET NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `published_at` | `TIMESTAMPTZ` | — |

**Table constraints:** `CHECK (status IN ('draft', 'published', 'superseded', 'revoked'))`; `UNIQUE (city_id, vehicle_type_id, version)`

## `seed_events`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `artifact_id` | `UUID` | NOT NULL REFERENCES seed_artifacts(id) ON DELETE RESTRICT |
| `action` | `TEXT` | NOT NULL |
| `previous_artifact_id` | `UUID` | REFERENCES seed_artifacts(id) ON DELETE SET NULL |
| `actor_id` | `UUID` | REFERENCES admin_users(id) ON DELETE SET NULL |
| `actor_name` | `TEXT` | NOT NULL DEFAULT 'System' |
| `reason` | `TEXT` | NOT NULL DEFAULT '' |
| `occurred_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

**Table constraints:** `CHECK (action IN ('compile', 'publish', 'rollback', 'revoke'))`

## `ordinance_uploads`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE CASCADE |
| `filename` | `TEXT` | NOT NULL DEFAULT '' |
| `kind` | `TEXT` | NOT NULL DEFAULT '' |
| `sha256` | `TEXT` | NOT NULL DEFAULT '' |
| `bytes` | `INTEGER` | NOT NULL DEFAULT 0 |
| `pages` | `INTEGER` | — |
| `status` | `TEXT` | NOT NULL DEFAULT 'parsed' |
| `row_count` | `INTEGER` | NOT NULL DEFAULT 0 |
| `diff` | `JSONB` | NOT NULL DEFAULT '{}'::jsonb |
| `ocr_text` | `JSONB` | NOT NULL DEFAULT '[]'::jsonb |
| `warning` | `TEXT` | NOT NULL DEFAULT '' |
| `uploaded_by` | `UUID` | REFERENCES admin_users(id) ON DELETE SET NULL |
| `uploaded_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `applied_at` | `TIMESTAMPTZ` | — |
| `applied_by` | `UUID` | REFERENCES admin_users(id) ON DELETE SET NULL |

**Table constraints:** `CHECK (status IN ('processing', 'parsed', 'ocr', 'scan'`

## `ordinance_rows`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `upload_id` | `UUID` | NOT NULL REFERENCES ordinance_uploads(id) ON DELETE CASCADE |
| `row_number` | `SMALLINT` | NOT NULL CHECK (row_number > 0) |
| `from_label` | `TEXT` | NOT NULL DEFAULT '' |
| `to_label` | `TEXT` | NOT NULL DEFAULT '' |
| `regular` | `NUMERIC(10,2)` | NOT NULL CHECK (regular >= 0) |
| `discounted` | `NUMERIC(10,2)` | — |
| `remark` | `TEXT` | NOT NULL DEFAULT '' |
| `page` | `INTEGER` | — |
| `confidence` | `NUMERIC(4,3)` | — |

**Table constraints:** `PRIMARY KEY (upload_id, row_number)`

## `trips`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `reference` | `TEXT` | NOT NULL UNIQUE |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE RESTRICT |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE RESTRICT |
| `matrix_version_id` | `UUID` | NOT NULL REFERENCES fare_matrix_versions(id) ON DELETE RESTRICT |
| `policy_version_id` | `UUID` | NOT NULL REFERENCES fare_policy_versions(id) ON DELETE RESTRICT |
| `origin` | `TEXT` | NOT NULL |
| `destination` | `TEXT` | NOT NULL |
| `distance_km` | `NUMERIC(7,2)` | NOT NULL CHECK (distance_km >= 0) |
| `duration_seconds` | `INTEGER` | NOT NULL CHECK (duration_seconds >= 0) |
| `passengers` | `SMALLINT` | NOT NULL CHECK (passengers >= 1) |
| `is_pakyaw` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `discount_code` | `discount_code` | NOT NULL DEFAULT 'none' |
| `exact_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (exact_fare >= 0) |
| `fare_min` | `NUMERIC(10,2)` | NOT NULL CHECK (fare_min >= 0) |
| `fare_max` | `NUMERIC(10,2)` | NOT NULL CHECK (fare_max >= 0) |
| `fare_source` | `TEXT` | NOT NULL DEFAULT 'distance_matrix' |
| `route_row_number` | `SMALLINT` | — |
| `status` | `trip_status` | NOT NULL DEFAULT 'completed' |
| `flag_reason` | `TEXT` | NOT NULL DEFAULT '' |
| `recorded_via` | `recorded_via` | NOT NULL DEFAULT 'fare_estimate' |
| `recorded_at` | `TIMESTAMPTZ` | NOT NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `client_trip_id` | `TEXT` | — |
| `device_id` | `TEXT` | — |
| `seed_version` | `INTEGER` | — |
| `fare_paid` | `NUMERIC(10,2)` | CHECK (fare_paid IS NULL OR fare_paid >= 0) |

## `trip_points`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `trip_id` | `UUID` | NOT NULL REFERENCES trips(id) ON DELETE CASCADE |
| `seq` | `SMALLINT` | NOT NULL CHECK (seq >= 0) |
| `recorded_at` | `TIMESTAMPTZ` | NOT NULL |
| `lat` | `NUMERIC(9,6)` | NOT NULL CHECK (lat BETWEEN -90 AND 90) |
| `lng` | `NUMERIC(9,6)` | NOT NULL CHECK (lng BETWEEN -180 AND 180) |

**Table constraints:** `PRIMARY KEY (trip_id, seq)`

## `ml_models`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `model_key` | `TEXT` | NOT NULL UNIQUE |
| `name` | `TEXT` | NOT NULL |
| `task` | `model_task` | NOT NULL DEFAULT 'fare_regression' |
| `target` | `TEXT` | NOT NULL DEFAULT 'exact_fare' |
| `description` | `TEXT` | NOT NULL DEFAULT '' |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

## `ml_model_versions`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `model_id` | `UUID` | NOT NULL REFERENCES ml_models(id) ON DELETE CASCADE |
| `version` | `INTEGER` | NOT NULL CHECK (version > 0) |
| `status` | `model_status` | NOT NULL DEFAULT 'candidate' |
| `algorithm` | `TEXT` | NOT NULL |
| `feature_names` | `TEXT[]` | NOT NULL |
| `coefficients` | `JSONB` | NOT NULL |
| `hyperparameters` | `JSONB` | NOT NULL DEFAULT '{}'::jsonb |
| `metrics` | `JSONB` | NOT NULL DEFAULT '{}'::jsonb |
| `residual_stddev` | `NUMERIC(12,4)` | — |
| `training_rows` | `INTEGER` | NOT NULL DEFAULT 0 |
| `trained_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `activated_at` | `TIMESTAMPTZ` | — |
| `artifact_uri` | `TEXT` | NOT NULL DEFAULT 'inline://coefficients' |
| `checksum` | `TEXT` | NOT NULL DEFAULT '' |

**Table constraints:** `UNIQUE (model_id, version)`

## `fare_quotes`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE RESTRICT |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE RESTRICT |
| `matrix_version_id` | `UUID` | NOT NULL REFERENCES fare_matrix_versions(id) ON DELETE RESTRICT |
| `policy_version_id` | `UUID` | NOT NULL REFERENCES fare_policy_versions(id) ON DELETE RESTRICT |
| `trip_id` | `UUID` | REFERENCES trips(id) ON DELETE CASCADE |
| `model_version_id` | `UUID` | REFERENCES ml_model_versions(id) ON DELETE SET NULL |
| `origin` | `TEXT` | — |
| `destination` | `TEXT` | — |
| `route_row_number` | `SMALLINT` | — |
| `distance_km` | `NUMERIC(7,2)` | NOT NULL CHECK (distance_km >= 0) |
| `passengers` | `SMALLINT` | NOT NULL CHECK (passengers >= 1) |
| `is_pakyaw` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `discount_code` | `discount_code` | NOT NULL DEFAULT 'none' |
| `base_rate` | `NUMERIC(10,2)` | NOT NULL CHECK (base_rate >= 0) |
| `seat_units` | `SMALLINT` | NOT NULL CHECK (seat_units >= 1) |
| `exact_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (exact_fare >= 0) |
| `fare_min` | `NUMERIC(10,2)` | NOT NULL CHECK (fare_min >= 0) |
| `fare_max` | `NUMERIC(10,2)` | NOT NULL CHECK (fare_max >= 0) |
| `fare_source` | `TEXT` | NOT NULL DEFAULT 'distance_matrix' |
| `source` | `TEXT` | NOT NULL DEFAULT 'api' |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

## `ml_training_samples`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `trip_id` | `UUID` | UNIQUE REFERENCES trips(id) ON DELETE CASCADE |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `vehicle_type_id` | `TEXT` | NOT NULL REFERENCES vehicle_types(id) ON DELETE CASCADE |
| `feature_set` | `TEXT` | NOT NULL DEFAULT 'fare-fair-v1' |
| `features` | `JSONB` | NOT NULL |
| `label_fare` | `NUMERIC(10,2)` | NOT NULL CHECK (label_fare >= 0) |
| `split` | `TEXT` | NOT NULL DEFAULT 'train' CHECK (split IN ('train', 'validation', 'test')) |
| `sample_weight` | `NUMERIC(6,3)` | NOT NULL DEFAULT 1 |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

## `ml_predictions`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `model_version_id` | `UUID` | NOT NULL REFERENCES ml_model_versions(id) ON DELETE CASCADE |
| `trip_id` | `UUID` | REFERENCES trips(id) ON DELETE SET NULL |
| `quote_id` | `UUID` | REFERENCES fare_quotes(id) ON DELETE SET NULL |
| `features` | `JSONB` | NOT NULL |
| `predicted_fare` | `NUMERIC(10,2)` | NOT NULL |
| `lower_bound` | `NUMERIC(10,2)` | NOT NULL |
| `upper_bound` | `NUMERIC(10,2)` | NOT NULL |
| `confidence` | `NUMERIC(5,4)` | NOT NULL CHECK (confidence BETWEEN 0 AND 1) |
| `latency_ms` | `INTEGER` | NOT NULL DEFAULT 0 |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |

## `fare_anomalies`

| Column | Type | Constraints / notes |
| --- | --- | --- |
| `id` | `UUID` | PRIMARY KEY DEFAULT gen_random_uuid() |
| `trip_id` | `UUID` | NOT NULL REFERENCES trips(id) ON DELETE CASCADE |
| `city_id` | `TEXT` | NOT NULL REFERENCES cities(id) ON DELETE CASCADE |
| `kind` | `TEXT` | NOT NULL |
| `severity` | `anomaly_severity` | NOT NULL DEFAULT 'medium' |
| `detail` | `TEXT` | NOT NULL DEFAULT '' |
| `detected_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT now() |
| `resolved_at` | `TIMESTAMPTZ` | — |
| `resolution_note` | `TEXT` | NOT NULL DEFAULT '' |

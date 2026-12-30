import type { Api } from './rules.types';

/** Databases that send a bill for each use, for servers that do not say it
 *  themselves. The same list as on the server. */
const CHARGED = new Set([
  'athena',
  'aws_dynamodb',
  'aws_redshift_db',
  'azure_documentdb',
  'azure_table',
  'bigquery',
  'databricks',
  'dremio',
  'hadoop_hdfs',
  'snowflake',
  'synapse',
  'trino',
]);

/** Reading its rows can cost money, so no page does it by itself. */
export const costsPerUse = ({
  charged,
  type,
}: Pick<Api, 'charged' | 'type'>): boolean => charged ?? CHARGED.has(type);

import { ConfigSchema } from 'src/app/shared/types/service';

/** A database's own settings that say where it is and who is asking. */
const DATABASE_BASICS = new Set([
  'host',
  'hosts',
  'port',
  'database',
  'username',
  'password',
  'serviceName',
  'account',
  'warehouse',
  'key',
  'secret',
  'region',
  'accountName',
  'accountKey',
  'securityToken',
  'keyspace',
  'catalog',
]);

/** The few fields to show for types with a long list. */
const TYPE_BASICS: Record<string, ReadonlySet<string>> = {
  rws: new Set(['baseUrl']),
  soap: new Set(['wsdl']),
  ai_connection: new Set(['provider', 'baseUrl', 'apiKey']),
  ai_chat: new Set(['systemPrompt']),
};

/** Tuning that most services never need; the other fields stay in view. */
const RARE = new Set([
  'allowNewUsers',
  'appRoleMap',
  'authType',
  'cacheEnabled',
  'cacheTtl',
  'capath',
  'context',
  'customProvider',
  'defaultTtl',
  'encoding',
  'groupRoleMap',
  'groupsClaim',
  'hostFingerprint',
  'iconClass',
  'mapGroupHierarchy',
  'mapGroupToRole',
  'namenodeRpcHost',
  'namenodeRpcPort',
  'options',
  'parameters',
  'passive',
  'protocol',
  'proxy',
  'publicPath',
  'relayState',
  'serviceEventMap',
  'timeout',
  'validateIdToken',
]);

/** Filled in through a picker on the page. */
const PICKED: Record<string, ReadonlySet<string>> = {
  ai_chat: new Set([
    'aiServiceId',
    'aiRoleId',
    'mcpServers',
    'defaultDataServices',
  ]),
  ai_connection: new Set(['defaultModel', 'allowedRoles']),
};

const HOST_AND_DATABASE = ['host', 'database'];
const AZURE_STORAGE = ['accountName', 'accountKey', 'protocol'];
/** Fields the server refuses to do without although the schema calls them
 *  optional. Types with a choice, such as a connection string in place of a
 *  host, are left to the server's own message. */
const ALSO_REQUIRED: Record<string, string[]> = {
  alloydb: HOST_AND_DATABASE,
  apache_hive: HOST_AND_DATABASE,
  aws_redshift_db: HOST_AND_DATABASE,
  firebird: HOST_AND_DATABASE,
  hana: HOST_AND_DATABASE,
  ibmdb2: HOST_AND_DATABASE,
  informix: HOST_AND_DATABASE,
  mariadb: HOST_AND_DATABASE,
  memsql: HOST_AND_DATABASE,
  mysql: HOST_AND_DATABASE,
  pgsql: HOST_AND_DATABASE,
  sqlanywhere: HOST_AND_DATABASE,
  sqlsrv: HOST_AND_DATABASE,
  sqlite: ['database'],
  aws_dynamodb: ['region'],
  azure_table: AZURE_STORAGE,
  aws_s3: ['region', 'container'],
  azure_blob: [...AZURE_STORAGE, 'container'],
  ftp_file: ['container'],
  hadoop_hdfs: ['container'],
  local_file: ['container'],
  sftp_file: ['container'],
  webdav_file: ['container'],
};

export function isRequired(type: string, field: ConfigSchema): boolean {
  return field.required || !!ALSO_REQUIRED[type]?.includes(field.name);
}

/** Which config fields a form shows at once, and which go under Advanced. */
export function splitFields(
  schema: ConfigSchema[],
  type: string,
  group: string | null
): { basic: ConfigSchema[]; advanced: ConfigSchema[] } {
  if (group === 'Script') {
    return { basic: [], advanced: schema.filter(f => f.name !== 'content') };
  }
  const fields = schema.filter(f => !PICKED[type]?.has(f.name));
  const shown =
    TYPE_BASICS[type] ?? (group === 'Database' ? DATABASE_BASICS : null);
  const basic = fields.filter(
    f => f.required || (shown ? shown.has(f.name) : !RARE.has(f.name))
  );
  // A type this list does not know: better everything than an empty form.
  return basic.length || TYPE_BASICS[type]
    ? { basic, advanced: fields.filter(f => !basic.includes(f)) }
    : { basic: fields, advanced: [] };
}

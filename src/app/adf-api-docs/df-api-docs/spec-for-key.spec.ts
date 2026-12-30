import { encodePaths, specForKey, toStandard } from './spec-for-key';

describe('specForKey', () => {
  it('keeps the calls the key may make, and the schemas they use', () => {
    const uses = (name: string) => ({
      responses: {
        200: {
          content: {
            json: { schema: { $ref: `#/components/schemas/${name}` } },
          },
        },
      },
    });
    const spec = {
      paths: {
        '/_table/members': { get: uses('Member'), delete: uses('Member') },
        '/_table/vault': { get: uses('Vault') },
      },
      components: { schemas: { Member: {}, Vault: {} } },
    };
    const rows = [
      {
        service: 'claims',
        component: '_table/members',
        verbMask: 1,
        requestorMask: 1,
      },
    ];
    const own = specForKey(
      spec as never,
      rows as never,
      'claims'
    ) as unknown as typeof spec;
    expect(Object.keys(own.paths)).toEqual(['/_table/members']);
    expect(Object.keys(own.paths['/_table/members'])).toEqual(['get']);
    expect(Object.keys(own.components.schemas)).toEqual(['Member']);
    // The page goes on with the whole one.
    expect(Object.keys(spec.paths)).toHaveLength(2);
  });

  it('leaves out what people wrote about the whole API', () => {
    const info = {
      title: 'Claims',
      description: 'Claims and the vault\n\n**Masked keys.** Stand-ins.',
    };
    const own = specForKey({ info, paths: {} } as never, [], 'claims');
    expect(own.info).toEqual({
      title: 'Claims',
      description: '**Masked keys.** Stand-ins.',
    });
    expect(info.description).toContain('vault');
  });

  describe('with the columns of its tables', () => {
    const generic = (name: string) => ({
      $ref: `#/components/responses/${name}`,
    });
    const body = { $ref: '#/components/requestBodies/RecordsRequest' };
    const call = { responses: { 200: generic('RecordsResponse') } };
    const one = { responses: { 200: generic('RecordResponse') } };
    const json = (name: string) => ({
      content: {
        'application/json': {
          schema: { $ref: `#/components/schemas/${name}` },
        },
      },
    });
    const spec = {
      paths: {
        '/_schema': { get: {} },
        '/_schema/members': { get: {} },
        '/_schema/vault': { get: {} },
        '/_table': { get: {} },
        '/_table/members': { get: call, post: { ...call, requestBody: body } },
        '/_table/members/{id}': { get: one },
        '/_table/vault': { get: call },
      },
      security: [{ BasicAuth: [] }, { ApiKeyHeader: [] }],
      components: {
        securitySchemes: {
          BasicAuth: { type: 'http' },
          ApiKeyHeader: {
            type: 'apiKey',
            in: 'header',
            name: 'X-DreamFactory-API-Key',
          },
        },
        responses: {
          RecordsResponse: json('RecordsResponse'),
          RecordResponse: json('RecordResponse'),
        },
        requestBodies: { RecordsRequest: json('RecordsRequest') },
        schemas: {
          RecordResponse: {},
          RecordsResponse: {
            properties: {
              resource: {},
              meta: { $ref: '#/components/schemas/Metadata' },
            },
          },
          RecordsRequest: { properties: { resource: {}, filter: {} } },
          Metadata: {},
        },
      },
    };
    const row = (component: string, verbMask = 1) => ({
      service: 'claims',
      component,
      verbMask,
      requestorMask: 1,
    });
    const column = (name: string, type: string, more = {}) => ({
      name,
      type,
      allowNull: false,
      ...more,
    });
    const own = (rows: object[], columns = [column('id', 'id')]) =>
      specForKey(spec as never, rows as never, 'claims', [
        { name: 'members', columns },
      ]) as any;

    it('has a masked value as the key gets it, and where it is the same', () => {
      const { components } = own(
        [row('_table/members')],
        [
          column('member_number', 'string', {
            masked: 'token',
            example: 'MBR-4471',
            same: ['claims.member_number'],
          }),
        ]
      );
      const written = JSON.stringify(components.schemas);
      expect(written).toContain('MBR-4471');
      expect(written).toContain(
        'Covered for this key, the same value in claims.member_number, so their records can be matched'
      );
    });

    it('writes each column with its type', () => {
      const { components, paths } = own(
        [row('_table/members', 3)],
        [
          column('member_id', 'reference'),
          column('paid', 'decimal'),
          column('is_test', 'boolean'),
          column('born', 'date'),
          column('at', 'timestamp', { allowNull: true }),
          column('name', 'string'),
        ]
      );
      expect(components.schemas.members.properties).toEqual({
        member_id: { type: 'integer' },
        paid: { type: 'number' },
        is_test: { type: 'boolean' },
        born: { type: 'string', format: 'date' },
        at: { type: 'string', nullable: true },
        name: { type: 'string' },
      });
      const list =
        paths['/_table/members'].get.responses[200].content['application/json']
          .schema.properties;
      expect(list.resource.items).toEqual({
        $ref: '#/components/schemas/members',
      });
      expect(list.meta).toBeDefined();
      const sent =
        paths['/_table/members'].post.requestBody.content['application/json']
          .schema.properties;
      expect(sent.resource.items.$ref).toBe('#/components/schemas/members');
      expect(sent.filter).toBeDefined();
    });

    it('says how a masked column comes', () => {
      const { properties } = own(
        [row('_table/members')],
        [
          column('born', 'date', { masked: 'year' }),
          column('member_id', 'id', { masked: 'number' }),
        ]
      ).components.schemas.members;
      expect(properties.born).toMatchObject({ type: 'string', nullable: true });
      expect(properties.born.format).toBeUndefined();
      expect(properties.member_id.type).toBe('integer');
    });

    it('has nothing of other tables, and no schema where it is not open', () => {
      const file = own([row('_table/members'), row('_table/members/*')]);
      expect(JSON.stringify(file)).not.toContain('vault');
      expect(Object.keys(file.paths)).toEqual([
        '/_table/members',
        '/_table/members/{id}',
      ]);
      const more = own([row('_table/members'), row('_schema/*')]);
      expect(Object.keys(more.paths)).toContain('/_schema/members');
      expect(JSON.stringify(more)).not.toContain('vault');
    });

    it('asks for the key and nothing else', () => {
      const file = own([row('_table/members')]);
      expect(file.security).toEqual([{ ApiKeyHeader: [] }]);
      expect(Object.keys(file.components.securitySchemes)).toEqual([
        'ApiKeyHeader',
      ]);
    });
  });

  it('describes the list of tables as it is answered', () => {
    const responses = {
      200: { $ref: '#/components/responses/TableSchemas' },
      default: { $ref: '#/components/responses/Error' },
    };
    const get = specForKey(
      { paths: { '/_table': { get: { responses } } } } as never,
      [
        {
          service: 'claims',
          component: '_table/*',
          verbMask: 1,
          requestorMask: 1,
        },
      ],
      'claims'
    ).paths['/_table'] as unknown as { get: { responses: typeof responses } };
    expect(JSON.stringify(get.get.responses[200])).toContain('"name"');
    expect(JSON.stringify(get.get.responses[200])).not.toContain('$ref');
    expect(get.get.responses.default).toEqual(responses.default);
  });

  it('names no way to read by POST where the key has none', () => {
    const get = {
      description:
        'Set the filter. Alternatively, to send it as posted data, use the getRecordsByPost() POST request and post it. Use fields.',
    };
    const spec = { paths: { '/_table/members': { get, post: {} } } };
    const read = (verbMask: number) =>
      specForKey(
        spec as never,
        [
          {
            service: 'claims',
            component: '_table/members',
            verbMask,
            requestorMask: 1,
          },
        ],
        'claims'
      ).paths['/_table/members'] as unknown as { get: typeof get };
    expect(read(1).get.description).toBe('Set the filter. Use fields.');
    expect(read(3).get.description).toBe(get.description);
  });
});

describe('a file for other programs', () => {
  it('has only fields and types of the standard', () => {
    const spec = {
      info: {
        title: 'Claims',
        version: '2.0',
        group: 'Database',
        description: null,
      },
      components: {
        securitySchemes: { Key: { type: 'apiKey', in: 'header', name: 'X' } },
        schemas: {
          FieldSchema: {
            name: 'db_field',
            type: 'object',
            properties: { name: { type: 'string' }, type: { type: 'string' } },
          },
          TableSchema: {
            name: 'db_table',
            type: 'object',
            properties: {
              field: { type: 'array', items: { type: 'db_field' } },
              other: { type: 'array', items: { type: 'nobody_knows' } },
            },
          },
        },
      },
    };
    const before = JSON.stringify(spec);
    expect(toStandard(spec as never)).toEqual({
      info: { title: 'Claims', version: '2.0' },
      components: {
        securitySchemes: { Key: { type: 'apiKey', in: 'header', name: 'X' } },
        schemas: {
          FieldSchema: {
            type: 'object',
            properties: { name: { type: 'string' }, type: { type: 'string' } },
          },
          TableSchema: {
            type: 'object',
            properties: {
              field: {
                type: 'array',
                items: { $ref: '#/components/schemas/FieldSchema' },
              },
              other: { type: 'array', items: { type: 'object' } },
            },
          },
        },
      },
    });
    expect(JSON.stringify(spec)).toBe(before);
  });

  it('writes the names of tables as an address has them', () => {
    const spec = { paths: { '/_table/Goods In/{id}': { get: {} } } };
    expect(encodePaths(spec as never).paths).toEqual({
      '/_table/Goods%20In/{id}': { get: {} },
    });
  });
});

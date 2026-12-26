import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ErrorExamCollectionModel } from '../../src/model/ErrorExamCollectionModel';
import { ErrorCollectsModel } from '../../src/model/ErrorCollectsModel';
import {
  cropErrorExamBuffer,
  ErrorExamCollectionService,
  normalizeErrorCollectMergeSchema,
  normalizeErrorExamSchema,
  normalizeLegacyErrorCollectMergeSchema,
} from '../../src/service/ErrorExamCollectionService';

function createTestImage() {
  const canvas = createCanvas(100, 80);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 100, 80);
  context.fillStyle = '#000000';
  context.fillRect(10, 10, 40, 30);
  return canvas.toBuffer('image/jpeg', 90);
}

describe('ErrorExamCollectionService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes the versioned pages schema', () => {
    expect(
      normalizeErrorExamSchema({
        version: 1,
        pages: [{ error_exams: ['https://example.com/a.jpg'] }, {}],
      })
    ).toEqual({
      version: 1,
      pages: [
        { error_exams: ['https://example.com/a.jpg'] },
        { error_exams: [] },
      ],
    });
  });

  it('crops a wrong-question polygon from the source image', async () => {
    const image = await loadImage(createTestImage());
    const cropped = cropErrorExamBuffer(
      image,
      [10, 10, 50, 10, 50, 40, 10, 40]
    );

    expect(cropped).not.toBeNull();
    const output = await loadImage(cropped!);
    expect(output.width).toBe(40);
    expect(output.height).toBe(30);
  });

  it('uploads wrong questions and stores them on one default page', async () => {
    const imageBase64 = createTestImage().toString('base64');
    const uploadStream = jest.fn().mockResolvedValue({ name: 'uploaded' });
    const create = jest
      .spyOn(ErrorExamCollectionModel, 'create')
      .mockImplementation(async values => {
        return {
          id: 12,
          requestid: (values as any).requestid,
        } as any;
      });
    const service = new ErrorExamCollectionService();
    service.ossService = { uploadStream } as any;

    await expect(
      service.createFromDetection('openid-1', imageBase64, [
        {
          block_type: 'wrong_question',
          location: [10, 10, 50, 10, 50, 40, 10, 40],
        },
        {
          block_type: 'question',
          location: [1, 1, 20, 1, 20, 20, 1, 20],
        },
      ])
    ).resolves.toEqual({
      requestid: expect.any(String),
      schema: {
        version: 1,
        pages: [
          {
            error_exams: [
              expect.stringMatching(
                /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_exam_.+\.jpg$/
              ),
            ],
          },
        ],
      },
    });
    expect(uploadStream).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      requestid: expect.any(String),
      openid: 'openid-1',
      schema_content: {
        version: 1,
        pages: [
          {
            error_exams: [
              expect.stringMatching(
                /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_exam_.+\.jpg$/
              ),
            ],
          },
        ],
      },
    });
  });

  it('normalizes merge pages with requestid and height', () => {
    expect(
      normalizeErrorCollectMergeSchema(
        '[[{"requestid":"requestid-1","height":100},{"requestid":"requestid-2","height":120}],[{"requestid":"requestid-3","height":80}]]'
      )
    ).toEqual([
      [
        { requestid: 'requestid-1', height: 100 },
        { requestid: 'requestid-2', height: 120 },
      ],
      [{ requestid: 'requestid-3', height: 80 }],
    ]);
  });

  it('still normalizes legacy string[][] merge schemas for reads', () => {
    expect(
      normalizeLegacyErrorCollectMergeSchema([
        ['requestid-1', 'requestid-2'],
        ['requestid-3'],
      ])
    ).toEqual([['requestid-1', 'requestid-2'], ['requestid-3']]);
  });

  it('uploads each base64 image and stores an error_collects row', async () => {
    const imageBase64 = createTestImage().toString('base64');
    const uploadStream = jest.fn().mockResolvedValue({ name: 'uploaded' });
    const bulkCreate = jest
      .spyOn(ErrorCollectsModel, 'bulkCreate')
      .mockResolvedValue([] as any);
    const service = new ErrorExamCollectionService();
    service.ossService = { uploadStream } as any;

    await expect(
      service.createFromBase64List('openid-1', [
        `data:image/jpeg;base64,${imageBase64}`,
        imageBase64,
      ])
    ).resolves.toMatchObject({
      openid: 'openid-1',
      count: 2,
      requestids: [expect.any(String), expect.any(String)],
      list: [
        {
          requestid: expect.any(String),
          exams_pic: expect.stringMatching(
            /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_collect_.+_1\.jpg$/
          ),
        },
        {
          requestid: expect.any(String),
          exams_pic: expect.stringMatching(
            /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_collect_.+_2\.jpg$/
          ),
        },
      ],
    });
    expect(uploadStream).toHaveBeenCalledTimes(2);
    expect(uploadStream).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        fileName: expect.stringMatching(
          /^pub\/openid-1\/error_collect_.+_1\.jpg$/
        ),
      })
    );
    expect(uploadStream).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        fileName: expect.stringMatching(
          /^pub\/openid-1\/error_collect_.+_2\.jpg$/
        ),
      })
    );
    expect(bulkCreate).toHaveBeenCalledWith([
      {
        requestid: expect.any(String),
        openid: 'openid-1',
        exams_pic: expect.stringMatching(
          /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_collect_.+_1\.jpg$/
        ),
      },
      {
        requestid: expect.any(String),
        openid: 'openid-1',
        exams_pic: expect.stringMatching(
          /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_collect_.+_2\.jpg$/
        ),
      },
    ]);
  });

  it('rejects an empty base64 error exam list', async () => {
    const uploadStream = jest.fn();
    const service = new ErrorExamCollectionService();
    service.ossService = { uploadStream } as any;

    await expect(
      service.createFromBase64List('openid-1', [])
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ERROR_EXAM_IMAGES',
    });
    expect(uploadStream).not.toHaveBeenCalled();
  });

  it('merges owned images with per-question heights', async () => {
    const findAll = jest
      .spyOn(ErrorCollectsModel, 'findAll')
      .mockResolvedValue([
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
        { requestid: 'requestid-2', exams_pic: 'https://example.com/2.jpg' },
        { requestid: 'requestid-3', exams_pic: 'https://example.com/3.jpg' },
      ] as any);
    const create = jest
      .spyOn(ErrorExamCollectionModel, 'create')
      .mockImplementation(async values => {
        return {
          requestid: (values as any).requestid,
        } as any;
      });
    const service = new ErrorExamCollectionService();
    const schema = [
      [
        { requestid: 'requestid-1', height: 100 },
        { requestid: 'requestid-2', height: 120 },
      ],
      [{ requestid: 'requestid-3', height: 80 }],
    ];

    await expect(
      service.merge('openid-1', schema, undefined, '数学错题集', '高中数学')
    ).resolves.toEqual({
      requestid: expect.any(String),
      exam_name: '数学错题集',
      exam_category: '高中数学',
      schema_content: schema,
      pages: [
        [
          {
            requestid: 'requestid-1',
            height: 100,
            exams_pic: 'https://example.com/1.jpg',
          },
          {
            requestid: 'requestid-2',
            height: 120,
            exams_pic: 'https://example.com/2.jpg',
          },
        ],
        [
          {
            requestid: 'requestid-3',
            height: 80,
            exams_pic: 'https://example.com/3.jpg',
          },
        ],
      ],
    });
    expect(findAll).toHaveBeenCalledWith({
      attributes: ['requestid', 'exams_pic'],
      where: {
        requestid: ['requestid-1', 'requestid-2', 'requestid-3'],
        openid: 'openid-1',
      },
      raw: true,
    });
    expect(create).toHaveBeenCalledWith({
      requestid: expect.any(String),
      openid: 'openid-1',
      exam_name: '数学错题集',
      exam_category: '高中数学',
      schema_content: schema,
    });
  });

  it('rejects merge requestids that are not all owned by the user', async () => {
    jest
      .spyOn(ErrorCollectsModel, 'findAll')
      .mockResolvedValue([
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
      ] as any);
    const create = jest.spyOn(ErrorExamCollectionModel, 'create');
    const service = new ErrorExamCollectionService();

    await expect(
      service.merge('openid-1', [
        [
          { requestid: 'requestid-1', height: 100 },
          { requestid: 'requestid-2', height: 100 },
        ],
      ])
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ERROR_COLLECT_REQUEST_ID',
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('updates schema_content when merge receives an existing requestid', async () => {
    const currentSchema = [[{ requestid: 'requestid-1', height: 80 }]];
    const nextSchema = [[{ requestid: 'requestid-1', height: 120 }]];
    jest
      .spyOn(ErrorCollectsModel, 'findAll')
      .mockResolvedValue([
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
      ] as any);
    const save = jest.fn().mockResolvedValue(undefined);
    const record = {
      requestid: 'collection-requestid-1',
      exam_name: '数学错题集',
      exam_category: '高中数学',
      schema_content: currentSchema,
      save,
    };
    const findOne = jest
      .spyOn(ErrorExamCollectionModel, 'findOne')
      .mockResolvedValue(record as any);
    const create = jest.spyOn(ErrorExamCollectionModel, 'create');
    const service = new ErrorExamCollectionService();

    await expect(
      service.merge(
        'openid-1',
        nextSchema,
        'collection-requestid-1',
        '物理错题集',
        '高中物理'
      )
    ).resolves.toEqual({
      requestid: 'collection-requestid-1',
      exam_name: '物理错题集',
      exam_category: '高中物理',
      schema_content: nextSchema,
      pages: [
        [
          {
            requestid: 'requestid-1',
            height: 120,
            exams_pic: 'https://example.com/1.jpg',
          },
        ],
      ],
    });
    expect(findOne).toHaveBeenCalledWith({
      where: {
        requestid: 'collection-requestid-1',
        openid: 'openid-1',
      },
    });
    expect(record.exam_name).toBe('物理错题集');
    expect(record.exam_category).toBe('高中物理');
    expect(record.schema_content).toEqual(nextSchema);
    expect(save).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it('preserves existing exam metadata when merge omits them', async () => {
    const schema = [[{ requestid: 'requestid-1', height: 120 }]];
    jest
      .spyOn(ErrorCollectsModel, 'findAll')
      .mockResolvedValue([
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
      ] as any);
    const save = jest.fn().mockResolvedValue(undefined);
    const record = {
      requestid: 'collection-requestid-1',
      exam_name: '数学错题集',
      exam_category: '高中数学',
      schema_content: [[{ requestid: 'requestid-1', height: 80 }]],
      save,
    };
    jest
      .spyOn(ErrorExamCollectionModel, 'findOne')
      .mockResolvedValue(record as any);
    const service = new ErrorExamCollectionService();

    await expect(
      service.merge('openid-1', schema, 'collection-requestid-1')
    ).resolves.toMatchObject({
      requestid: 'collection-requestid-1',
      exam_name: '数学错题集',
      exam_category: '高中数学',
    });
    expect(record.exam_name).toBe('数学错题集');
    expect(record.exam_category).toBe('高中数学');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid exam metadata', async () => {
    const findAll = jest.spyOn(ErrorCollectsModel, 'findAll');
    const service = new ErrorExamCollectionService();
    const schema = [[{ requestid: 'requestid-1', height: 100 }]];

    await expect(
      service.merge('openid-1', schema, undefined, 123, '高中数学')
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ERROR_EXAM_COLLECTION_METADATA',
    });
    await expect(
      service.merge(
        'openid-1',
        schema,
        undefined,
        '数学错题集',
        'x'.repeat(129)
      )
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ERROR_EXAM_COLLECTION_METADATA',
    });
    expect(findAll).not.toHaveBeenCalled();
  });

  it('rejects updating a merge collection owned by another user', async () => {
    jest
      .spyOn(ErrorCollectsModel, 'findAll')
      .mockResolvedValue([
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
      ] as any);
    jest.spyOn(ErrorExamCollectionModel, 'findOne').mockResolvedValue(null);
    const service = new ErrorExamCollectionService();

    await expect(
      service.merge(
        'openid-1',
        [[{ requestid: 'requestid-1', height: 100 }]],
        'other-user-collection'
      )
    ).rejects.toMatchObject({
      status: 404,
      code: 'ERROR_EXAM_COLLECTION_NOT_FOUND',
    });
  });

  it('rejects merge items without a positive height', async () => {
    await expect(
      Promise.resolve().then(() =>
        normalizeErrorCollectMergeSchema([
          [{ requestid: 'requestid-1', height: 0 }],
        ])
      )
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ERROR_COLLECT_MERGE_SCHEMA',
    });
  });

  it('loads owned images by requestid in the requested order', async () => {
    const findAll = jest
      .spyOn(ErrorCollectsModel, 'findAll')
      .mockResolvedValue([
        { requestid: 'requestid-2', exams_pic: 'https://example.com/2.jpg' },
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
      ] as any);
    const service = new ErrorExamCollectionService();

    await expect(
      service.getImagesByRequestIds('openid-1', ['requestid-1', 'requestid-2'])
    ).resolves.toEqual({
      openid: 'openid-1',
      count: 2,
      list: [
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
        { requestid: 'requestid-2', exams_pic: 'https://example.com/2.jpg' },
      ],
    });
    expect(findAll).toHaveBeenCalledWith({
      attributes: ['requestid', 'exams_pic'],
      where: {
        requestid: ['requestid-1', 'requestid-2'],
        openid: 'openid-1',
      },
      raw: true,
    });
  });

  it('rejects image lookup when any requestid is not owned by the user', async () => {
    jest
      .spyOn(ErrorCollectsModel, 'findAll')
      .mockResolvedValue([
        { requestid: 'requestid-1', exams_pic: 'https://example.com/1.jpg' },
      ] as any);
    const service = new ErrorExamCollectionService();

    await expect(
      service.getImagesByRequestIds('openid-1', ['requestid-1', 'requestid-2'])
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ERROR_COLLECT_REQUEST_ID',
    });
  });

  it('rejects duplicate image requestids in one lookup', async () => {
    const findAll = jest.spyOn(ErrorCollectsModel, 'findAll');
    const service = new ErrorExamCollectionService();

    await expect(
      service.getImagesByRequestIds('openid-1', ['requestid-1', 'requestid-1'])
    ).rejects.toMatchObject({
      status: 400,
      code: 'DUPLICATE_ERROR_COLLECT_REQUEST_ID',
    });
    expect(findAll).not.toHaveBeenCalled();
  });

  it('persists moving an existing image to another page', async () => {
    const save = jest.fn().mockResolvedValue(undefined);
    const record = {
      id: 12,
      requestid: 'requestid-1',
      schema_content: {
        version: 1,
        pages: [
          {
            error_exams: [
              'https://fms.whalepea.com/pub/openid-1/a.jpg',
              'https://fms.whalepea.com/pub/openid-1/b.jpg',
            ],
          },
        ],
      },
      save,
    };
    jest
      .spyOn(ErrorExamCollectionModel, 'findOne')
      .mockResolvedValue(record as any);
    const service = new ErrorExamCollectionService();
    const schema = {
      version: 1,
      pages: [
        {
          error_exams: ['https://fms.whalepea.com/pub/openid-1/a.jpg'],
        },
        {
          error_exams: ['https://fms.whalepea.com/pub/openid-1/b.jpg'],
        },
      ],
    };

    await expect(
      service.updatePages('openid-1', 'requestid-1', schema)
    ).resolves.toEqual({
      requestid: 'requestid-1',
      schema,
    });
    expect(ErrorExamCollectionModel.findOne).toHaveBeenCalledWith({
      where: {
        requestid: 'requestid-1',
        openid: 'openid-1',
      },
    });
    expect(record.schema_content).toEqual(schema);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('finds a collection by requestid and current openid', async () => {
    jest.spyOn(ErrorExamCollectionModel, 'findOne').mockResolvedValue({
      requestid: 'requestid-1',
      exam_name: '数学错题集',
      exam_category: '高中数学',
      schema_content: {
        version: 1,
        pages: [
          {
            error_exams: ['https://fms.whalepea.com/pub/openid-1/a.jpg'],
          },
        ],
      },
      created_at: new Date('2026-11-14T08:00:00.000Z'),
      updated_at: new Date('2026-11-14T08:01:00.000Z'),
    } as any);
    const service = new ErrorExamCollectionService();

    await expect(
      service.getByRequestId('openid-1', 'requestid-1')
    ).resolves.toMatchObject({
      requestid: 'requestid-1',
      exam_name: '数学错题集',
      exam_category: '高中数学',
      schema: {
        version: 1,
        pages: [
          {
            error_exams: ['https://fms.whalepea.com/pub/openid-1/a.jpg'],
          },
        ],
      },
    });
    expect(ErrorExamCollectionModel.findOne).toHaveBeenCalledWith({
      attributes: [
        'requestid',
        'exam_name',
        'exam_category',
        'schema_content',
        'created_at',
        'updated_at',
      ],
      where: {
        requestid: 'requestid-1',
        openid: 'openid-1',
      },
    });
  });

  it('reads new merge collections that include question heights', async () => {
    const schemaContent = [
      [{ requestid: 'requestid-1', height: 100 }],
      [{ requestid: 'requestid-2', height: 80 }],
    ];
    jest.spyOn(ErrorExamCollectionModel, 'findOne').mockResolvedValue({
      requestid: 'requestid-merged',
      exam_name: '英语错题集',
      exam_category: '高中英语',
      schema_content: schemaContent,
      created_at: new Date('2026-12-12T08:00:00.000Z'),
      updated_at: new Date('2026-12-12T08:01:00.000Z'),
    } as any);
    const service = new ErrorExamCollectionService();

    await expect(
      service.getByRequestId('openid-1', 'requestid-merged')
    ).resolves.toMatchObject({
      requestid: 'requestid-merged',
      exam_name: '英语错题集',
      exam_category: '高中英语',
      schema: schemaContent,
      schema_content: schemaContent,
    });
  });

  it('deletes an owned collection by requestid', async () => {
    const destroy = jest
      .spyOn(ErrorExamCollectionModel, 'destroy')
      .mockResolvedValue(1);
    const service = new ErrorExamCollectionService();

    await expect(
      service.deleteByRequestId('openid-1', 'collection-requestid-1')
    ).resolves.toEqual({
      requestid: 'collection-requestid-1',
      deleted: true,
    });
    expect(destroy).toHaveBeenCalledWith({
      where: {
        requestid: 'collection-requestid-1',
        openid: 'openid-1',
      },
    });
  });

  it('rejects deleting a collection that is not owned by the user', async () => {
    jest.spyOn(ErrorExamCollectionModel, 'destroy').mockResolvedValue(0);
    const service = new ErrorExamCollectionService();

    await expect(
      service.deleteByRequestId('openid-1', 'other-user-collection')
    ).rejects.toMatchObject({
      status: 404,
      code: 'ERROR_EXAM_COLLECTION_NOT_FOUND',
    });
  });

  it('rejects an invalid collection requestid before deleting', async () => {
    const destroy = jest.spyOn(ErrorExamCollectionModel, 'destroy');
    const service = new ErrorExamCollectionService();

    await expect(
      service.deleteByRequestId('openid-1', '')
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ERROR_EXAM_REQUEST_ID',
    });
    expect(destroy).not.toHaveBeenCalled();
  });

  it('loads all collections for an openid when pagination is omitted', async () => {
    const rows = [
      {
        requestid: 'requestid-2',
        exam_name: '数学错题集',
        exam_category: '高中数学',
        schema_content: {
          version: 1,
          pages: [{ error_exams: ['https://example.com/b.jpg'] }],
        },
        created_at: new Date('2026-11-14T09:00:00.000Z'),
        updated_at: new Date('2026-11-14T09:00:00.000Z'),
      },
      {
        requestid: 'requestid-1',
        exam_name: null,
        exam_category: null,
        schema_content: {
          version: 1,
          pages: [{ error_exams: ['https://example.com/a.jpg'] }],
        },
        created_at: new Date('2026-11-14T08:00:00.000Z'),
        updated_at: new Date('2026-11-14T08:00:00.000Z'),
      },
    ];
    const findAll = jest
      .spyOn(ErrorExamCollectionModel, 'findAll')
      .mockResolvedValue(rows as any);
    const service = new ErrorExamCollectionService();

    await expect(service.listByOpenid('openid-1')).resolves.toMatchObject({
      openid: 'openid-1',
      count: 2,
      page: null,
      limit: null,
      hasMore: false,
      list: [
        {
          requestid: 'requestid-2',
          exam_name: '数学错题集',
          exam_category: '高中数学',
        },
        {
          requestid: 'requestid-1',
          exam_name: null,
          exam_category: null,
        },
      ],
    });
    expect(findAll).toHaveBeenCalledWith({
      attributes: [
        'requestid',
        'exam_name',
        'exam_category',
        'schema_content',
        'created_at',
        'updated_at',
      ],
      where: { openid: 'openid-1' },
      order: [
        ['created_at', 'DESC'],
        ['id', 'DESC'],
      ],
      raw: true,
    });
  });

  it('loads one page of collections by openid', async () => {
    const findAndCountAll = jest
      .spyOn(ErrorExamCollectionModel, 'findAndCountAll')
      .mockResolvedValue({
        count: 21,
        rows: [
          {
            requestid: 'requestid-21',
            exam_name: '物理错题集',
            exam_category: '高中物理',
            schema_content: {
              version: 1,
              pages: [{ error_exams: [] }],
            },
            created_at: new Date(),
            updated_at: new Date(),
          },
        ],
      } as any);
    const service = new ErrorExamCollectionService();

    await expect(
      service.listByOpenid('openid-1', '3', '10')
    ).resolves.toMatchObject({
      openid: 'openid-1',
      count: 21,
      page: 3,
      limit: 10,
      offset: 20,
      hasMore: false,
      list: [
        {
          requestid: 'requestid-21',
          exam_name: '物理错题集',
          exam_category: '高中物理',
        },
      ],
    });
    expect(findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: [
          'requestid',
          'exam_name',
          'exam_category',
          'schema_content',
          'created_at',
          'updated_at',
        ],
        where: { openid: 'openid-1' },
        offset: 20,
        limit: 10,
        raw: true,
      })
    );
  });

  it('does not allow adding or removing images when moving pages', async () => {
    jest.spyOn(ErrorExamCollectionModel, 'findOne').mockResolvedValue({
      id: 12,
      requestid: 'requestid-1',
      schema_content: {
        version: 1,
        pages: [
          {
            error_exams: ['https://fms.whalepea.com/pub/openid-1/a.jpg'],
          },
        ],
      },
      save: jest.fn(),
    } as any);
    const service = new ErrorExamCollectionService();

    await expect(
      service.updatePages('openid-1', 'requestid-1', {
        version: 1,
        pages: [
          {
            error_exams: ['https://fms.whalepea.com/pub/openid-1/other.jpg'],
          },
        ],
      })
    ).rejects.toMatchObject({
      status: 400,
      code: 'ERROR_EXAM_IMAGES_CHANGED',
    });
  });
});

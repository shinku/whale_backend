import { ErrorCollectController } from '../../src/controller/error_collect';

const OSS_PUBLIC_DOMAIN = 'https://fms.whalepea.com';

function createController(body: Record<string, any> = {}) {
  const controller = new ErrorCollectController();
  controller.ctx = {
    request: { body },
    get: jest.fn((name: string) =>
      name === 'x-user-id' ? 'openid-1' : undefined
    ),
  } as any;
  controller.ossService = {
    mainDomain: OSS_PUBLIC_DOMAIN,
    uploadStream: jest.fn().mockResolvedValue({}),
  } as any;
  return controller;
}

describe('ErrorCollectController', () => {
  it('uses the corrected image for erasure and detection', async () => {
    const source = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    const corrected = Buffer.from('corrected-image');
    const controller = createController({
      media_id: `data:image/jpeg;base64,${source.toString('base64')}`,
    });
    const detection = {
      code: 0,
      message: 'success',
      requestId: 'detect-request-1',
      data: {
        width: 1000,
        height: 1400,
        structure_result: [
          {
            block_type: 'wrong_question',
            location: [1, 2, 3, 4, 5, 6, 7, 8],
          },
        ],
      },
    };
    controller.imageService = {
      cropEnhanceImage: jest.fn().mockResolvedValue({
        data: {
          code: 200,
          result: {
            origin_width: 920,
            origin_height: 1216,
            image_list: [
              {
                image: corrected.toString('base64'),
                cropped_width: 800,
                cropped_height: 1100,
                position: [10, 10, 790, 10, 790, 1090, 10, 1090],
                angle: 0,
              },
            ],
          },
        },
      }),
      eraserHandWriteImage: jest.fn().mockResolvedValue({
        data: {
          code: 0,
          message: 'success',
          result: {
            image: 'erased-image-base64',
          },
        },
      }),
    } as any;
    controller.errorCollectService = {
      collect: jest.fn().mockResolvedValue(detection),
    } as any;
    const createFromDetection = jest.fn();
    controller.errorExamCollectionService = {
      createFromDetection,
    } as any;

    await expect(controller.errorCollect()).resolves.toEqual({
      code: 0,
      message: 'success',
      requestId: 'detect-request-1',
      data: {
        correction: {
          origin_width: 920,
          origin_height: 1216,
          cropped_width: 800,
          cropped_height: 1100,
          position: [10, 10, 790, 10, 790, 1090, 10, 1090],
          angle: 0,
          file: expect.stringMatching(
            /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_collect_corrected_.*\.jpg$/
          ),
        },
        eraser: {
          code: 0,
          message: 'success',
          result: {
            image: expect.stringMatching(
              /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_collect_erased_.*\.jpg$/
            ),
          },
        },
        detection: detection.data,
      },
    });
    expect(controller.imageService.cropEnhanceImage).toHaveBeenCalledWith(
      source,
      {
        correct_direction: 1,
        jpeg_quality: 90,
      }
    );
    expect(controller.imageService.eraserHandWriteImage).toHaveBeenCalledWith(
      corrected
    );
    expect(controller.ossService.uploadStream).toHaveBeenCalledTimes(2);
    expect(
      (controller.ossService.uploadStream as jest.Mock).mock.calls.map(
        ([option]) => option.fileName
      )
    ).toEqual([
      expect.stringMatching(
        /^pub\/openid-1\/error_collect_corrected_.*\.jpg$/
      ),
      expect.stringMatching(/^pub\/openid-1\/error_collect_erased_.*\.jpg$/),
    ]);
    expect(controller.errorCollectService.collect).toHaveBeenCalledWith(
      corrected.toString('base64')
    );
    expect(createFromDetection).not.toHaveBeenCalled();
  });

  it('starts handwriting erasure and detection without waiting for each other', async () => {
    const source = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    const corrected = Buffer.from('corrected-image');
    const controller = createController({
      media_id: source.toString('base64'),
    });
    let resolveEraser: (value: any) => void;
    let resolveCollect: (value: any) => void;
    const eraserPending = new Promise(resolve => {
      resolveEraser = resolve;
    });
    const collectPending = new Promise(resolve => {
      resolveCollect = resolve;
    });
    controller.imageService = {
      cropEnhanceImage: jest.fn().mockResolvedValue({
        data: {
          code: 200,
          result: {
            image_list: [{ image: corrected.toString('base64') }],
          },
        },
      }),
      eraserHandWriteImage: jest.fn().mockReturnValue(eraserPending),
    } as any;
    controller.errorCollectService = {
      collect: jest.fn().mockReturnValue(collectPending),
    } as any;

    const resultPending = controller.errorCollect();
    for (
      let attempt = 0;
      attempt < 50 &&
      !(controller.imageService.eraserHandWriteImage as jest.Mock).mock.calls
        .length;
      attempt += 1
    ) {
      await new Promise(resolve => setTimeout(resolve, 2));
    }

    expect(controller.imageService.eraserHandWriteImage).toHaveBeenCalledWith(
      corrected
    );
    expect(controller.errorCollectService.collect).toHaveBeenCalledWith(
      corrected.toString('base64')
    );

    resolveEraser({
      data: { code: 0, result: { image: 'erased-image-base64' } },
    });
    resolveCollect({
      code: 0,
      message: 'success',
      data: { structure_result: [] },
    });
    await expect(resultPending).resolves.toMatchObject({
      code: 0,
      data: {
        eraser: {
          code: 0,
          result: {
            image: expect.stringMatching(
              /^https:\/\/fms\.whalepea\.com\/pub\/openid-1\/error_collect_erased_.*\.jpg$/
            ),
          },
        },
        detection: { structure_result: [] },
      },
    });
  });

  it('ignores legacy points and lets the service detect corners', async () => {
    const source = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    const cropPosition = [20, 10, 110, 20, 100, 90, 10, 80];
    const controller = createController({
      media_id: source.toString('base64'),
      points: cropPosition,
      crop_position: cropPosition,
    });
    controller.imageService = {
      cropEnhanceImage: jest.fn().mockResolvedValue({
        data: {
          code: 200,
          result: {
            image_list: [
              { image: Buffer.from('corrected').toString('base64') },
            ],
          },
        },
      }),
      eraserHandWriteImage: jest.fn().mockResolvedValue({
        data: { code: 0, result: { image: 'erased-image-base64' } },
      }),
    } as any;
    controller.errorCollectService = {
      collect: jest.fn().mockResolvedValue({
        code: 0,
        message: 'success',
        data: { structure_result: [] },
      }),
    } as any;

    await controller.errorCollect();

    expect(controller.imageService.cropEnhanceImage).toHaveBeenCalledWith(
      source,
      {
        correct_direction: 1,
        jpeg_quality: 90,
      }
    );
  });

  it('rejects a missing media_id before calling image services', async () => {
    const controller = createController();
    controller.imageService = {
      cropEnhanceImage: jest.fn(),
      eraserHandWriteImage: jest.fn(),
    } as any;

    await expect(controller.errorCollect()).rejects.toMatchObject({
      message: 'media_id is required',
    });
    expect(controller.imageService.cropEnhanceImage).not.toHaveBeenCalled();
    expect(controller.imageService.eraserHandWriteImage).not.toHaveBeenCalled();
  });

  it('collects error exams from base64 images', async () => {
    const base64List = ['image-base64-1', 'image-base64-2'];
    const controller = createController({ base64_list: base64List });
    const collection = {
      requestid: 'requestid-1',
      exams_pic: 'https://example.com/error-collect-1.jpg',
    };
    controller.errorExamCollectionService = {
      createFromBase64List: jest.fn().mockResolvedValue(collection),
    } as any;

    await expect(controller.collectErrorExams()).resolves.toEqual({
      data: collection,
    });
    expect(
      controller.errorExamCollectionService.createFromBase64List
    ).toHaveBeenCalledWith('openid-1', base64List);
  });

  it('merges image requestids into pages', async () => {
    const schemaContent = [
      [
        { requestid: 'requestid-1', height: 100 },
        { requestid: 'requestid-2', height: 120 },
      ],
      [{ requestid: 'requestid-3', height: 80 }],
    ];
    const controller = createController({
      exam_name: '数学错题集',
      exam_category: '高中数学',
      schema_content: schemaContent,
    });
    const merged = {
      requestid: 'merged-requestid-1',
      schema_content: schemaContent,
      pages: [],
    };
    controller.errorExamCollectionService = {
      merge: jest.fn().mockResolvedValue(merged),
    } as any;

    await expect(controller.mergeErrorExams()).resolves.toEqual({
      data: merged,
    });
    expect(controller.errorExamCollectionService.merge).toHaveBeenCalledWith(
      'openid-1',
      schemaContent,
      undefined,
      '数学错题集',
      '高中数学'
    );
  });

  it('updates an existing collection when requestid is provided', async () => {
    const schemaContent = [[{ requestid: 'requestid-1', height: 120 }]];
    const controller = createController({
      requestid: 'collection-requestid-1',
      exam_name: '物理错题集',
      exam_category: '高中物理',
      schema_content: schemaContent,
    });
    const merged = {
      requestid: 'collection-requestid-1',
      schema_content: schemaContent,
      pages: [],
    };
    controller.errorExamCollectionService = {
      merge: jest.fn().mockResolvedValue(merged),
    } as any;

    await expect(controller.mergeErrorExams()).resolves.toEqual({
      data: merged,
    });
    expect(controller.errorExamCollectionService.merge).toHaveBeenCalledWith(
      'openid-1',
      schemaContent,
      'collection-requestid-1',
      '物理错题集',
      '高中物理'
    );
  });

  it('loads images by requestids for the current user', async () => {
    const requestids = ['requestid-1', 'requestid-2'];
    const controller = createController({ requestids });
    const images = {
      openid: 'openid-1',
      count: 2,
      list: [
        {
          requestid: 'requestid-1',
          exams_pic: 'https://example.com/1.jpg',
        },
        {
          requestid: 'requestid-2',
          exams_pic: 'https://example.com/2.jpg',
        },
      ],
    };
    controller.errorExamCollectionService = {
      getImagesByRequestIds: jest.fn().mockResolvedValue(images),
    } as any;

    await expect(controller.getErrorCollectImages()).resolves.toEqual({
      data: images,
    });
    expect(
      controller.errorExamCollectionService.getImagesByRequestIds
    ).toHaveBeenCalledWith('openid-1', requestids);
  });

  it('updates pages with the current user openid', async () => {
    const schema = {
      version: 1,
      pages: [{ error_exams: [] }],
    };
    const controller = createController({ schema });
    controller.errorExamCollectionService = {
      updatePages: jest.fn().mockResolvedValue({
        requestid: 'requestid-1',
        schema,
      }),
    } as any;

    await expect(
      controller.updateErrorExamPages('requestid-1')
    ).resolves.toEqual({
      data: {
        requestid: 'requestid-1',
        schema,
      },
    });
    expect(
      controller.errorExamCollectionService.updatePages
    ).toHaveBeenCalledWith('openid-1', 'requestid-1', schema);
  });

  it('deletes an error exam collection for the current user', async () => {
    const controller = createController();
    controller.errorExamCollectionService = {
      deleteByRequestId: jest.fn().mockResolvedValue({
        requestid: 'collection-requestid-1',
        deleted: true,
      }),
    } as any;

    await expect(
      controller.deleteErrorExamCollection('collection-requestid-1')
    ).resolves.toEqual({
      data: {
        requestid: 'collection-requestid-1',
        deleted: true,
      },
    });
    expect(
      controller.errorExamCollectionService.deleteByRequestId
    ).toHaveBeenCalledWith('openid-1', 'collection-requestid-1');
  });

  it('lists collections by query openid and pagination', async () => {
    const controller = createController();
    controller.ctx.query = {
      openid: 'openid-1',
      page: '2',
      limit: '10',
    };
    controller.errorExamCollectionService = {
      listByOpenid: jest.fn().mockResolvedValue({
        openid: 'openid-1',
        count: 1,
        list: [
          {
            requestid: 'requestid-1',
            exam_name: '物理错题集',
            exam_category: '高中物理',
          },
        ],
      }),
    } as any;

    await expect(controller.listErrorExamCollections()).resolves.toEqual({
      data: {
        openid: 'openid-1',
        count: 1,
        list: [
          {
            requestid: 'requestid-1',
            exam_name: '物理错题集',
            exam_category: '高中物理',
          },
        ],
      },
    });
    expect(
      controller.errorExamCollectionService.listByOpenid
    ).toHaveBeenCalledWith('openid-1', '2', '10');
  });
});

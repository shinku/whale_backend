import { FileController } from '../../src/controller/file';

function createController(body: Record<string, any> = {}) {
  const controller = new FileController();
  controller.ctx = {
    request: { body },
    get: jest.fn((name: string) =>
      name === 'x-user-id' ? 'openid-1' : undefined
    ),
  } as any;
  return controller;
}

describe('FileController error exam collection', () => {
  it('returns the persisted collection with the detection result', async () => {
    const controller = createController({ media_id: 'image-base64' });
    controller.errorCollectService = {
      collect: jest.fn().mockResolvedValue({
        code: 0,
        message: 'success',
        data: {
          structure_result: [
            {
              block_type: 'wrong_question',
              location: [1, 2, 3, 4, 5, 6, 7, 8],
            },
          ],
        },
      }),
    } as any;
    controller.errorExamCollectionService = {
      createFromDetection: jest.fn().mockResolvedValue({
        requestid: 'requestid-1',
        schema: {
          version: 1,
          pages: [
            {
              error_exams: [
                'https://fms.whalepea.com/pub/openid-1/error_exam_1.jpg',
              ],
            },
          ],
        },
      }),
    } as any;

    await expect(controller.errorCollect()).resolves.toMatchObject({
      code: 0,
      requestid: 'requestid-1',
      error_exam_collection: {
        requestid: 'requestid-1',
        schema: {
          version: 1,
          pages: [
            {
              error_exams: [
                'https://fms.whalepea.com/pub/openid-1/error_exam_1.jpg',
              ],
            },
          ],
        },
      },
    });
    expect(
      controller.errorExamCollectionService.createFromDetection
    ).toHaveBeenCalledWith(
      'openid-1',
      'image-base64',
      [
        {
          block_type: 'wrong_question',
          location: [1, 2, 3, 4, 5, 6, 7, 8],
        },
      ]
    );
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
        count: 12,
        list: [],
      }),
    } as any;

    await expect(controller.listErrorExamCollections()).resolves.toEqual({
      data: {
        openid: 'openid-1',
        count: 12,
        list: [],
      },
    });
    expect(
      controller.errorExamCollectionService.listByOpenid
    ).toHaveBeenCalledWith('openid-1', '2', '10');
  });
});

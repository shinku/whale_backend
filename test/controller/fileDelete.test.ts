import { FileController } from '../../src/controller/file';
import { UserRecordModel } from '../../src/model/UserRecord';

function createController(options: {
  body?: Record<string, any>;
  query?: Record<string, any>;
  userId?: string;
  headerUserId?: string;
} = {}) {
  const controller = new FileController();
  controller.ctx = {
    request: {
      body: options.body || {},
    },
    query: options.query || {},
    userId: options.userId,
    get: jest.fn((name: string) =>
      name === 'x-user-id' ? options.headerUserId : undefined
    ),
  } as any;
  return controller;
}

describe('FileController.deleteMyUpload', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('deletes by id and the current openid', async () => {
    const destroy = jest.spyOn(UserRecordModel, 'destroy').mockResolvedValue(1);

    await expect(
      createController({
        body: { id: '128' },
        headerUserId: 'openid-1',
      }).deleteMyUpload()
    ).resolves.toEqual({
      data: {
        id: 128,
        deleted: true,
      },
    });
    expect(destroy).toHaveBeenCalledWith({
      where: {
        id: 128,
        user_id: 'openid-1',
      },
    });
  });

  it('requires a positive integer id', async () => {
    await expect(
      createController({
        body: { id: 0 },
        headerUserId: 'openid-1',
      }).deleteMyUpload()
    ).rejects.toMatchObject({
      status: 400,
      code: 'FILE_RECORD_ID_INVALID',
    });
  });

  it('requires the current user openid', async () => {
    await expect(
      createController({ body: { id: 128 } }).deleteMyUpload()
    ).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
  });

  it('does not reveal whether another user owns the record', async () => {
    jest.spyOn(UserRecordModel, 'destroy').mockResolvedValue(0);

    await expect(
      createController({
        body: { id: 128 },
        headerUserId: 'openid-other',
      }).deleteMyUpload()
    ).rejects.toMatchObject({
      status: 404,
      code: 'FILE_RECORD_NOT_FOUND',
      message: '文件不存在或无权删除',
    });
  });
});

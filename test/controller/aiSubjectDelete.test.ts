import { Ai } from '../../src/controller/ai';
import { AiSubjectStoreModel } from '../../src/model/AiSubjectStoreModel';

function createController(openid?: string) {
  const controller = new Ai();
  controller.ctx = {
    get: jest.fn((name: string) =>
      name === 'x-user-id' ? openid : undefined
    ),
  } as any;
  return controller;
}

describe('Ai subject delete', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('deletes a record only when requestid and current openid match', async () => {
    const destroy = jest
      .spyOn(AiSubjectStoreModel, 'destroy')
      .mockResolvedValue(1);

    await expect(
      createController('openid-1').deleteSubject('requestid-1')
    ).resolves.toEqual({
      data: {
        requestid: 'requestid-1',
        deleted: true,
      },
    });
    expect(destroy).toHaveBeenCalledWith({
      where: {
        requestid: 'requestid-1',
        openid: 'openid-1',
      },
    });
  });

  it('returns 404 when the record does not belong to the current openid', async () => {
    jest.spyOn(AiSubjectStoreModel, 'destroy').mockResolvedValue(0);

    await expect(
      createController('openid-other').deleteSubject('requestid-1')
    ).rejects.toMatchObject({
      status: 404,
      code: 'AI_SUBJECT_NOT_FOUND',
      message: '记录不存在或无权删除',
    });
  });

  it('requires the current user openid', async () => {
    const destroy = jest.spyOn(AiSubjectStoreModel, 'destroy');

    await expect(
      createController().deleteSubject('requestid-1')
    ).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    expect(destroy).not.toHaveBeenCalled();
  });

  it('validates requestid before deleting', async () => {
    await expect(
      createController('openid-1').deleteSubject('   ')
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_REQUEST_ID',
    });
  });
});

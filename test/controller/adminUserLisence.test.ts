import { UserLisenceController } from '../../src/controller/admin/userLisence';
import { AdminModel } from '../../src/model/AdminModel';

function createController(query: Record<string, any> = {}) {
  const controller = new UserLisenceController();
  controller.ctx = {
    query,
    get: jest.fn().mockReturnValue(undefined),
  } as any;
  return controller;
}

describe('UserLisenceController', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('authorizes a matching user_id and admin_type', async () => {
    const findOne = jest.spyOn(AdminModel, 'findOne').mockResolvedValue({
      user_id: 'openid-1',
      admin_type: 'operator',
    } as any);
    const controller = createController({
      user_id: 'openid-1',
      admin_type: 'operator',
    });

    await expect(controller.check()).resolves.toEqual({
      data: {
        user_id: 'openid-1',
        admin_type: 'operator',
        authorized: true,
      },
    });
    expect(findOne).toHaveBeenCalledWith({
      attributes: ['user_id', 'admin_type'],
      where: {
        user_id: 'openid-1',
        admin_type: 'operator',
      },
      raw: true,
    });
  });

  it('returns authorized false when the admin combination is absent', async () => {
    jest.spyOn(AdminModel, 'findOne').mockResolvedValue(null);
    const controller = createController({
      userId: 'openid-1',
      adminType: 'super_admin',
    });

    await expect(controller.check()).resolves.toMatchObject({
      data: {
        authorized: false,
        user_id: 'openid-1',
        admin_type: 'super_admin',
      },
    });
  });

  it('falls back to x-user-id for user_id', async () => {
    jest.spyOn(AdminModel, 'findOne').mockResolvedValue(null);
    const controller = createController({ admin_type: 'operator' });
    controller.ctx.get = jest.fn((name: string) =>
      name === 'x-user-id' ? 'header-openid' : undefined
    );

    await expect(controller.check()).resolves.toMatchObject({
      data: {
        user_id: 'header-openid',
        admin_type: 'operator',
      },
    });
  });

  it('requires user_id and admin_type', async () => {
    await expect(createController({}).check()).rejects.toMatchObject({
      status: 400,
      code: 'ADMIN_USER_ID_REQUIRED',
    });
    await expect(
      createController({ user_id: 'openid-1' }).check()
    ).rejects.toMatchObject({
      status: 400,
      code: 'ADMIN_TYPE_REQUIRED',
    });
  });
});

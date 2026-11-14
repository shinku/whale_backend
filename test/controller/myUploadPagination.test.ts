import { FileController } from '../../src/controller/file';
import { UserRecordModel } from '../../src/model/UserRecord';

function createController(query: Record<string, any>) {
  const controller = new FileController();
  controller.ctx = {
    query,
    get: jest.fn((name: string) =>
      name === 'x-user-id' ? 'openid-1' : undefined
    ),
  } as any;
  return controller;
}

function createRecord(index: number) {
  return {
    id: index,
    image_url_after: `pub/openid-1/${index}.pdf`,
    lane: 'whale',
    createdAt: new Date(),
  };
}

describe('FileController.getMyUpload pagination', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns hasMore=true when another page exists', async () => {
    jest.spyOn(UserRecordModel, 'count').mockResolvedValue(21);
    jest
      .spyOn(UserRecordModel, 'findAll')
      .mockResolvedValue(
        Array.from({ length: 10 }, (_, index) =>
          createRecord(21 - index)
        ) as any
      );

    await expect(
      createController({
        page: '2',
        limit: '10',
        lane: 'whale',
      }).getMyUpload()
    ).resolves.toMatchObject({
      count: 21,
      page: 2,
      limit: 10,
      offset: 10,
      hasMore: true,
    });
  });

  it('returns hasMore=false on the final page', async () => {
    jest.spyOn(UserRecordModel, 'count').mockResolvedValue(21);
    jest
      .spyOn(UserRecordModel, 'findAll')
      .mockResolvedValue([createRecord(1)] as any);

    await expect(
      createController({
        page: '3',
        limit: '10',
        lane: 'whale',
      }).getMyUpload()
    ).resolves.toMatchObject({
      count: 21,
      page: 3,
      limit: 10,
      offset: 20,
      hasMore: false,
    });
  });
});

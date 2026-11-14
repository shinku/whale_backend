import { Column, DataType, Model, Table } from 'sequelize-typescript';

/**
 * AI 生成结果存储（出题、图片翻译等）
 *
 * 查询有效期 24 小时，不再通过定时任务物理清理过期记录。
 * createdAt / updatedAt 由 sequelize 自动维护，过期判断使用 createdAt。
 */
@Table({
  tableName: 'ai_subject_store',
  comment: 'AI 生成结果存储，有效期 24 小时',
  indexes: [
    {
      name: 'idx_ai_subject_store_requestid',
      unique: true,
      fields: ['requestid'],
    },
    {
      name: 'idx_ai_subject_store_openid_created',
      fields: ['openid', 'createdAt'],
    },
  ],
})
export class AiSubjectStoreModel extends Model {
  @Column({
    type: DataType.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  })
  id!: number;

  @Column({
    type: DataType.STRING(64),
    allowNull: false,
    comment: '接口返回给前端的唯一请求 id（uuid）',
  })
  requestid!: string;

  @Column({
    type: DataType.STRING(64),
    allowNull: true,
    comment: '业务类型，由前端在生成结果后更新',
  })
  type!: string | null;

  @Column({
    type: DataType.STRING(128),
    allowNull: true,
    comment: '创建记录的用户 openid',
  })
  openid!: string | null;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
    comment: '模型结果纯文本或 JSON',
  })
  store_content!: string;
}

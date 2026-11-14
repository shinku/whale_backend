import {
  Column,
  CreatedAt,
  DataType,
  Model,
  Table,
  UpdatedAt,
} from 'sequelize-typescript';

export type AppAccessTokenSource = 'miniprogram' | 'officeserver';

@Table({
  tableName: 'token_store',
  comment: '小程序/公众号接口 access_token 缓存',
  indexes: [
    {
      name: 'uk_token_store_from',
      unique: true,
      fields: ['from'],
    },
  ],
})
export class TokenStoreModel extends Model {
  @Column({
    type: DataType.BIGINT.UNSIGNED,
    primaryKey: true,
    autoIncrement: true,
  })
  id!: number;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
    comment: '微信接口调用凭证',
  })
  access_token!: string;

  @Column({
    type: DataType.STRING(32),
    allowNull: false,
    field: 'from',
    comment: 'miniprogram|officeserver',
  })
  from!: AppAccessTokenSource;

  @Column({
    type: DataType.DATE,
    allowNull: false,
    comment: '微信返回的凭证实际过期时间',
  })
  expires_time!: Date;

  @CreatedAt
  @Column({
    type: DataType.DATE,
    field: 'created_at',
  })
  created_at!: Date;

  @UpdatedAt
  @Column({
    type: DataType.DATE,
    field: 'updated_at',
  })
  updated_at!: Date;
}

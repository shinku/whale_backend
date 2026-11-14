import {
  Column,
  CreatedAt,
  DataType,
  Model,
  Table,
  UpdatedAt,
} from 'sequelize-typescript';

@Table({
  tableName: 'adminlogin_table',
  comment: 'H5 管理员扫码登录会话',
  indexes: [
    {
      name: 'uk_adminlogin_scene',
      unique: true,
      fields: ['scene'],
    },
    {
      name: 'uk_adminlogin_token',
      unique: true,
      fields: ['token'],
    },
    {
      name: 'idx_adminlogin_expires_time',
      fields: ['expires_time'],
    },
  ],
})
export class AdminLoginModel extends Model {
  @Column({
    type: DataType.BIGINT.UNSIGNED,
    primaryKey: true,
    autoIncrement: true,
  })
  id!: number;

  @Column({
    type: DataType.DATE,
    allowNull: false,
    comment: '待扫码凭证或登录 token 的过期时间',
  })
  expires_time!: Date;

  @Column({
    type: DataType.STRING(64),
    allowNull: true,
    comment: '登录成功后生成的 UUID token',
  })
  token!: string | null;

  @Column({
    type: DataType.STRING(128),
    allowNull: true,
    comment: '小程序用户 openid',
  })
  openid!: string | null;

  @Column({
    type: DataType.STRING(64),
    allowNull: false,
    comment: '小程序码 scene，对应 H5 轮询标识',
  })
  scene!: string;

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

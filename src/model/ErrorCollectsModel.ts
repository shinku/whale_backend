import {
  Column,
  CreatedAt,
  DataType,
  Model,
  Table,
  UpdatedAt,
} from 'sequelize-typescript';

@Table({
  tableName: 'error_collects',
  comment: '错题图片上传记录，每张图片对应一个 requestid',
  indexes: [
    {
      name: 'uk_error_collects_requestid',
      unique: true,
      fields: ['requestid'],
    },
    {
      name: 'idx_error_collects_openid',
      fields: ['openid'],
    },
  ],
})
export class ErrorCollectsModel extends Model {
  @Column({
    type: DataType.BIGINT.UNSIGNED,
    primaryKey: true,
    autoIncrement: true,
  })
  id!: number;

  @Column({
    type: DataType.STRING(64),
    allowNull: false,
    comment: '图片记录的唯一 id（uuid），用于 merge 时分组',
  })
  requestid!: string;

  @Column({
    type: DataType.STRING(128),
    allowNull: false,
    comment: '上传图片的用户 openid',
  })
  openid!: string;

  @Column({
    type: DataType.STRING(1024),
    allowNull: false,
    comment: 'OSS 图片地址',
  })
  exams_pic!: string;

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

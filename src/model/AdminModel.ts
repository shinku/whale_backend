import {
  Column,
  CreatedAt,
  DataType,
  Model,
  Table,
  UpdatedAt,
} from 'sequelize-typescript';

@Table({
  tableName: 'admins',
  comment: '运营后台管理员权限',
  indexes: [
    {
      name: 'uk_admins_user_admin_type',
      unique: true,
      fields: ['user_id', 'admin_type'],
    },
    {
      name: 'idx_admins_admin_type',
      fields: ['admin_type'],
    },
  ],
})
export class AdminModel extends Model {
  @Column({
    type: DataType.BIGINT.UNSIGNED,
    primaryKey: true,
    autoIncrement: true,
  })
  id!: number;

  @Column({
    type: DataType.STRING(64),
    allowNull: false,
    comment: '用户 openid',
  })
  user_id!: string;

  @Column({
    type: DataType.STRING(32),
    allowNull: false,
    comment: '管理员类型/运营后台角色',
  })
  admin_type!: string;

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

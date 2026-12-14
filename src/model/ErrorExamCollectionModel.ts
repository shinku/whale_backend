import {
  Column,
  CreatedAt,
  DataType,
  Model,
  Table,
  UpdatedAt,
} from 'sequelize-typescript';

export interface ErrorExamPage {
  error_exams: string[];
}

export interface ErrorExamSchema {
  version: 1;
  pages: ErrorExamPage[];
}

export interface ErrorCollectMergeItem {
  requestid: string;
  height: number;
}

export type ErrorCollectMergeSchema = ErrorCollectMergeItem[][];
export type LegacyErrorCollectMergeSchema = string[][];
export type ErrorExamCollectionContent =
  | ErrorExamSchema
  | ErrorCollectMergeSchema
  | LegacyErrorCollectMergeSchema;

@Table({
  tableName: 'error_exam_collection',
  comment: '用户错题集，保存错题图片布局或图片 requestid 分组',
  indexes: [
    {
      name: 'uk_error_exam_collection_requestid',
      unique: true,
      fields: ['requestid'],
    },
    {
      name: 'idx_error_exam_collection_openid',
      fields: ['openid'],
    },
  ],
})
export class ErrorExamCollectionModel extends Model {
  @Column({
    type: DataType.BIGINT.UNSIGNED,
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
    type: DataType.STRING(128),
    allowNull: false,
    comment: '创建错题集的用户 openid',
  })
  openid!: string;

  @Column({
    type: DataType.STRING(128),
    allowNull: true,
    field: 'exam_name',
    comment: '试卷名称',
  })
  exam_name!: string | null;

  @Column({
    type: DataType.STRING(128),
    allowNull: true,
    field: 'exam_category',
    comment: '试卷分类',
  })
  exam_category!: string | null;

  @Column({
    type: DataType.JSON,
    allowNull: false,
    field: 'schema_content',
    comment: '错题集页面数据；merge 后为 { requestid, height }[][]',
  })
  schema_content!: ErrorExamCollectionContent;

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

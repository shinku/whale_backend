# 运营后台管理员权限检查

用于运营后台判断某个用户是否具备指定管理员类型。

## 请求

```http
GET /admin/user_lisence?user_id=<openid>&admin_type=operator
```

| 参数         | 必填 | 说明                                               |
| ------------ | ---- | -------------------------------------------------- |
| `user_id`    | 是   | 用户 openid；未传时可回退读取请求头 `x-user-id`    |
| `admin_type` | 是   | 管理员类型/运营后台角色，对应 `admins.admin_type`  |

也兼容 `userId` 和 `adminType` 参数名。

## 响应

有权限：

```json
{
  "status": 200,
  "data": {
    "user_id": "1731827391738912",
    "admin_type": "operator",
    "authorized": true
  }
}
```

无权限时仍返回 HTTP 200：

```json
{
  "status": 200,
  "data": {
    "user_id": "1731827391738912",
    "admin_type": "super_admin",
    "authorized": false
  }
}
```

缺少参数返回 `400`：

- `ADMIN_USER_ID_REQUIRED`
- `ADMIN_TYPE_REQUIRED`

## 数据表

`admins`：

| 字段         | 说明                               |
| ------------ | ---------------------------------- |
| `id`         | 自增主键                           |
| `user_id`    | 用户 openid                        |
| `admin_type` | 管理员类型/运营后台角色            |
| `created_at` | 创建时间                           |
| `updated_at` | 更新时间                           |

唯一索引：`user_id + admin_type`。同一用户可以有多个管理员类型。

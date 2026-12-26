import { VipOrderModel } from '../../src/model/VipOrderModel';
import { VipPlanModel } from '../../src/model/VipPlanModel';
import { VipRefundModel } from '../../src/model/VipRefundModel';
import { VipTransactionModel } from '../../src/model/VipTransactionModel';
import { VipMembershipService } from '../../src/service/VipMembershipService';
import { VipService } from '../../src/service/VipService';
import { WxPayService } from '../../src/service/WxPayService';

let restoreSequelize: (() => void) | undefined;

function mockDatabaseTransaction() {
  const original = Object.getOwnPropertyDescriptor(VipOrderModel, 'sequelize');
  const commit = jest.fn().mockResolvedValue(undefined);
  const rollback = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(VipOrderModel, 'sequelize', {
    configurable: true,
    value: {
      transaction: jest.fn().mockResolvedValue({
        commit,
        rollback,
      }),
    },
  });
  restoreSequelize = () => {
    if (original) {
      Object.defineProperty(VipOrderModel, 'sequelize', original);
    } else {
      delete (VipOrderModel as any).sequelize;
    }
  };
  return { commit, rollback };
}

function createWxPayMock() {
  return {
    getMerchantIdentity: jest.fn().mockReturnValue({
      appId: 'wx-app',
      mchId: 'wx-mch',
    }),
    createH5Order: jest.fn().mockResolvedValue(
      'https://wx.tenpay.com/pay?prepay_id=wx-h5&redirect_url=https%3A%2F%2Fwww.whalepea.com%2Fvip-pay'
    ),
    closeOrder: jest.fn().mockResolvedValue(undefined),
    queryOrder: jest.fn(),
    createRefund: jest.fn(),
  };
}

function createService() {
  const service = new VipService();
  const wxPayService = createWxPayMock();
  service.wxPayService = wxPayService as any;
  service.vipMembershipService = new VipMembershipService();
  return { service, wxPayService };
}

const quarterPlan = {
  plan_id: 'quarter',
  name: '季卡会员',
  member_type: 'quarterly',
  duration_days: 90,
  price_cents: 2880,
};

describe('VipService H5 order creation', () => {
  afterEach(() => {
    restoreSequelize?.();
    restoreSequelize = undefined;
    jest.restoreAllMocks();
  });

  it('creates an anonymous order with the server plan price', async () => {
    const { service, wxPayService } = createService();
    jest.spyOn(VipPlanModel, 'bulkCreate').mockResolvedValue([]);
    jest.spyOn(VipPlanModel, 'findOne').mockResolvedValue(quarterPlan as any);
    jest.spyOn(VipOrderModel, 'findOne').mockResolvedValue(null);
    const order = {
      id: 1,
      order_no: 'HP20261226000000123456',
      user_id: null,
      payment_type: 'WX_MWEB_H5',
      plan_id: quarterPlan.plan_id,
      plan_snapshot: {
        planId: quarterPlan.plan_id,
        name: quarterPlan.name,
        memberType: quarterPlan.member_type,
        durationDays: quarterPlan.duration_days,
        priceCents: quarterPlan.price_cents,
      },
      amount_cents: quarterPlan.price_cents,
      currency: 'CNY',
      status: 'CREATING',
      h5_session_id: 'session-1',
      h5_pay_url: null,
      public_token: 'public-order-token',
      created_at: new Date(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const createSpy = jest
      .spyOn(VipOrderModel, 'create')
      .mockResolvedValue(order as any);

    const result = await service.createH5Order({
      planId: 'quarter',
      amountCents: 1,
      openid: 'client-openid',
      clientIp: '203.0.113.8',
      clientSessionId: 'session_1',
    } as any);

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: null,
        payment_type: 'WX_MWEB_H5',
        amount_cents: 2880,
        plan_snapshot: expect.objectContaining({
          priceCents: 2880,
        }),
      })
    );
    expect(wxPayService.createH5Order).toHaveBeenCalledWith(
      expect.objectContaining({
        outTradeNo: order.order_no,
        amountCents: 2880,
        payerClientIp: '203.0.113.8',
      })
    );
    expect(result.data).toMatchObject({
      orderNo: order.order_no,
      status: 'pending',
      amountCents: 2880,
      paymentUrl: order.h5_pay_url,
      orderToken: 'public-order-token',
    });
    expect(order.save).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid client IP before creating an order', async () => {
    const { service } = createService();

    await expect(
      service.createH5Order({
        planId: 'month',
        clientIp: 'not-an-ip',
        clientSessionId: 'session-1',
      })
    ).rejects.toMatchObject({
      code: 'INVALID_CLIENT_IP',
      status: 400,
    });
  });

  it('reuses a recent pending order for the same browser session', async () => {
    const { service, wxPayService } = createService();
    jest.spyOn(VipPlanModel, 'bulkCreate').mockResolvedValue([]);
    jest.spyOn(VipPlanModel, 'findOne').mockResolvedValue(quarterPlan as any);
    jest.spyOn(VipOrderModel, 'findOne').mockResolvedValue({
      order_no: 'HP_PENDING',
      plan_id: 'quarter',
      plan_snapshot: { name: '季卡会员' },
      amount_cents: 2880,
      status: 'PENDING',
      h5_pay_url: 'https://wx.tenpay.com/existing',
      public_token: 'existing-token',
      created_at: new Date(),
    } as any);
    const createSpy = jest.spyOn(VipOrderModel, 'create');

    const result = await service.createH5Order({
      planId: 'quarter',
      clientIp: '203.0.113.8',
      clientSessionId: 'session-1',
    });

    expect(result.data).toMatchObject({
      orderNo: 'HP_PENDING',
      paymentUrl: 'https://wx.tenpay.com/existing',
      orderToken: 'existing-token',
    });
    expect(createSpy).not.toHaveBeenCalled();
    expect(wxPayService.createH5Order).not.toHaveBeenCalled();
  });
});

describe('VipService H5 payment settlement', () => {
  afterEach(() => {
    restoreSequelize?.();
    restoreSequelize = undefined;
    jest.restoreAllMocks();
  });

  it('binds the payer openid from a verified MWEB callback before granting', async () => {
    const db = mockDatabaseTransaction();
    const order = {
      id: 1,
      order_no: 'HP_CALLBACK',
      user_id: null,
      payment_type: 'WX_MWEB_H5',
      amount_cents: 990,
      currency: 'CNY',
      status: 'PENDING',
      plan_snapshot: { memberType: 'monthly', durationDays: 30 },
      update: jest.fn().mockResolvedValue(undefined),
    };
    const lockedOrder = {
      ...order,
      update: jest.fn().mockResolvedValue(undefined),
    };
    jest
      .spyOn(VipOrderModel, 'findOne')
      .mockResolvedValueOnce(order as any)
      .mockResolvedValueOnce(lockedOrder as any);
    const { service } = createService();
    const grantSpy = jest
      .spyOn(service as any, 'grantMembership')
      .mockResolvedValue(undefined);

    await service.handlePaymentNotification({
      appid: 'wx-app',
      mchid: 'wx-mch',
      out_trade_no: 'HP_CALLBACK',
      transaction_id: 'wx-h5-tx',
      trade_type: 'MWEB',
      trade_state: 'SUCCESS',
      amount: { total: 990, currency: 'CNY' },
      payer: { openid: 'payer-openid' },
    });

    expect(lockedOrder.user_id).toBe('payer-openid');
    expect(lockedOrder.update).toHaveBeenCalledWith(
      { user_id: 'payer-openid' },
      { transaction: expect.any(Object) }
    );
    expect(grantSpy).toHaveBeenCalledWith(
      lockedOrder,
      expect.objectContaining({ trade_type: 'MWEB' }),
      'CALLBACK',
      expect.any(Object)
    );
    expect(db.commit).toHaveBeenCalledTimes(1);
    expect(db.rollback).not.toHaveBeenCalled();
  });

  it('rejects an H5 callback without payer openid', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(VipOrderModel, 'findOne').mockResolvedValue({
      order_no: 'HP_CALLBACK',
      user_id: null,
      payment_type: 'WX_MWEB_H5',
      amount_cents: 990,
      currency: 'CNY',
      status: 'PENDING',
    } as any);
    const { service } = createService();

    await expect(
      service.handlePaymentNotification({
        appid: 'wx-app',
        mchid: 'wx-mch',
        out_trade_no: 'HP_CALLBACK',
        transaction_id: 'wx-h5-tx',
        trade_type: 'MWEB',
        trade_state: 'SUCCESS',
        amount: { total: 990, currency: 'CNY' },
      })
    ).rejects.toThrow('微信支付交易信息校验失败');
  });

  it('polls an H5 order with its opaque token and performs a throttled query', async () => {
    const order = {
      order_no: 'HP_QUERY',
      payment_type: 'WX_MWEB_H5',
      public_token: 'query-token',
      plan_snapshot: {
        name: '月卡会员',
        durationDays: 30,
      },
      amount_cents: 990,
      status: 'PENDING',
      created_at: new Date(Date.now() - 5000),
      last_wx_query_at: null,
      update: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(VipOrderModel, 'findOne').mockResolvedValue(order as any);
    const { service } = createService();
    const settled = {
      ...order,
      status: 'PAID',
      paid_at: new Date(),
      membership_end_at: new Date('2027-01-25T00:00:00.000Z'),
    };
    const querySpy = jest
      .spyOn(service, 'queryAndSettleOrder')
      .mockResolvedValue(settled as any);

    const result = await service.getH5Order('HP_QUERY', 'query-token');

    expect(querySpy).toHaveBeenCalledWith(order, false);
    expect(order.update).toHaveBeenCalledWith({
      last_wx_query_at: expect.any(Date),
    });
    expect(result.data).toMatchObject({
      orderNo: 'HP_QUERY',
      status: 'paid',
      membershipEndAt: expect.any(Date),
    });
  });

  it('hides an H5 order when the query token is wrong', async () => {
    jest.spyOn(VipOrderModel, 'findOne').mockResolvedValue({
      payment_type: 'WX_MWEB_H5',
      public_token: 'expected-token',
    } as any);
    const { service } = createService();

    await expect(
      service.getH5Order('HP_QUERY', 'wrong-token')
    ).rejects.toMatchObject({
      status: 404,
      code: 'H5_ORDER_NOT_FOUND',
    });
  });

  it('refunds a paid H5 order through the ordinary WeChat refund API', async () => {
    const { service, wxPayService } = createService();
    const latestOrder = {
      order_no: 'HP_PAID',
      transaction_id: 'wx-h5-tx',
      amount_cents: 990,
      currency: 'CNY',
      membership_end_at: new Date('2099-01-01T00:00:00.000Z'),
      update: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(VipRefundModel, 'findOne').mockResolvedValue(null);
    jest
      .spyOn(service as any, 'findLatestPaidOrder')
      .mockResolvedValue(latestOrder);
    const refund = {
      order_no: 'HP_PAID',
      out_refund_no: 'VR_H5',
      amount_cents: 990,
      status: 'CREATING',
      save: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    };
    jest
      .spyOn(VipRefundModel, 'create')
      .mockResolvedValue(refund as any);
    jest.spyOn(VipTransactionModel, 'findOne').mockResolvedValue({
      source: 'CALLBACK',
      payment_type: 'WX_MWEB_H5',
    } as any);
    wxPayService.createRefund.mockImplementation(async params => ({
      refund_id: 'wx-refund-1',
      out_refund_no: params.outRefundNo,
      status: 'PROCESSING',
    }));

    const result = await service.requestRefund(
      'payer-openid',
      'HP_PAID',
      'admin'
    );

    expect(wxPayService.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({
        outTradeNo: 'HP_PAID',
        transactionId: 'wx-h5-tx',
        amountCents: 990,
      })
    );
    expect(result.data.status).toBe('processing');
  });
});

describe('WxPayService H5 order request', () => {
  it('builds a WAP order and appends an encoded redirect URL', async () => {
    const service = new WxPayService();
    service.config = {
      appId: 'wx-mini-app',
      mchId: 'merchant-1',
      notifyUrl: 'https://api.whalepea.com/api/pay/wechat/notify/vip',
      h5ReturnUrl: 'https://www.whalepea.com/vip-pay',
      h5AppName: '鲸鱼会员',
      h5AppUrl: 'https://www.whalepea.com/',
    } as any;
    const request = jest
      .spyOn(service as any, 'request')
      .mockResolvedValue({
        h5_url: 'https://wx.tenpay.com/cgi-bin/mmpayweb-bin/checkmweb?prepay_id=wx1',
      });

    const result = await service.createH5Order({
      outTradeNo: 'HP_ORDER_1',
      description: '鲸鱼会员-月卡会员',
      amountCents: 990,
      payerClientIp: '203.0.113.8',
      expiresAt: new Date('2026-12-26T10:00:00.000Z'),
    });

    expect(request).toHaveBeenCalledWith(
      'POST',
      '/v3/pay/transactions/h5',
      expect.objectContaining({
        appid: 'wx-mini-app',
        mchid: 'merchant-1',
        out_trade_no: 'HP_ORDER_1',
        time_expire: '2026-12-26T18:00:00+08:00',
        amount: {
          total: 990,
          currency: 'CNY',
        },
        scene_info: {
          payer_client_ip: '203.0.113.8',
          h5_info: {
            type: 'Wap',
            app_name: '鲸鱼会员',
            app_url: 'https://www.whalepea.com/',
          },
        },
      })
    );
    expect(result).toBe(
      'https://wx.tenpay.com/cgi-bin/mmpayweb-bin/checkmweb?prepay_id=wx1&redirect_url=https%3A%2F%2Fwww.whalepea.com%2Fvip-pay%3ForderNo%3DHP_ORDER_1'
    );
  });

  it('rejects an H5 response without h5_url', async () => {
    const service = new WxPayService();
    service.config = {
      appId: 'wx-mini-app',
      mchId: 'merchant-1',
      notifyUrl: 'https://api.whalepea.com/api/pay/wechat/notify/vip',
      h5ReturnUrl: 'https://www.whalepea.com/vip-pay',
      h5AppName: '鲸鱼会员',
      h5AppUrl: 'https://www.whalepea.com/',
    } as any;
    jest.spyOn(service as any, 'request').mockResolvedValue({});

    await expect(
      service.createH5Order({
        outTradeNo: 'HP_ORDER_2',
        description: '会员',
        amountCents: 990,
        payerClientIp: '203.0.113.8',
        expiresAt: new Date(),
      })
    ).rejects.toMatchObject({
      code: 'WX_NO_H5_URL',
      status: 502,
    });
  });
});

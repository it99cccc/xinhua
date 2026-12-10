import type { World } from '@/utils/engine';

type BeijingDrafts = Pick<World, 'schemes'> & Pick<World['lc'], 'masters' | 'runtimes' | 'indicators'>;

const records: BeijingDrafts = {
  "masters": [
    {
      "targets": [
        {
          "label": "职域首年期交保费",
          "value": 10000000,
          "unit": "元"
        },
        {
          "label": "团体业务部职域首年期交保费",
          "value": 6000000,
          "unit": "元"
        },
        {
          "label": "健康保险部职域首年期交保费",
          "value": 4000000,
          "unit": "元"
        }
      ],
      "attachments": [
        {
          "name": "附件二：团险渠道2026年职域首月冲刺竞赛方案.docx",
          "kind": "签报",
          "by": "韩雪",
          "at": "2026-11-30 10:27"
        }
      ],
      "name": "团险渠道2026年职域首月冲刺竞赛方案",
      "orgId": "BR-01",
      "channel": "团险",
      "periodStart": "2026-01-01",
      "periodEnd": "2026-01-31",
      "goal": "职域首年期交保费1000万元，其中团体业务部600万元、健康保险部400万元。共享预算98.1万元，其中团体业务部58.86万元（合同30万、代理28.86万），健康保险部39.24万元（合同30万、代理9.24万）。两种合同身份的预算可在总额度内调剂。",
      "id": "M-BJ-GROUP-202601",
      "code": "ZF-BR-01-202601-02",
      "createdBy": "韩雪（北京分公司团体业务部）",
      "createdAt": "2026-11-30 10:18",
      "sharedBudgets": [
        {
          "id": "budgetmx8d4gno14",
          "name": "职域首月冲刺两奖共享预算",
          "amount": 981000,
          "schemeIds": [
            "S-mx8ctelj9",
            "S-mx8ctf7ac"
          ]
        }
      ],
      "rules": {
        "version": 1,
        "carrier": {
          "id": "MR-M-BJ-GROUP-202601",
          "code": "（提交立项时生成）",
          "status": "draft",
          "version": 1,
          "updatedAt": "",
          "updatedBy": "",
          "basic": {
            "name": "",
            "category": "BD",
            "subCategory": "",
            "channel": "团险",
            "initiatorLevel": "分公司",
            "orgId": "BR-01",
            "undertake": "01",
            "periodStart": "2026-01-01",
            "periodEnd": "2026-01-31",
            "milestones": [],
            "budgetSubject": null,
            "budgetAmount": null,
            "targets": [],
            "orgBasis": "latest"
          },
          "participants": {
            "objectType": "person",
            "scopes": [
              {
                "id": "self",
                "relation": "self"
              }
            ],
            "orgScope": [],
            "population": {
              "mode": "rule"
            },
            "eligibility": {
              "id": "g-MR-M-BJ-GROUP-202601",
              "logic": "and",
              "items": []
            }
          },
          "measures": [],
          "rewards": [],
          "settlement": {
            "method": null,
            "channels": [],
            "tax": "合并佣金计税",
            "taxConfirmed": false,
            "evidence": [],
            "schemeCap": {
              "enabled": false,
              "base": "budget",
              "overflow": null
            },
            "relations": [],
            "crossSchemePolicy": null,
            "crossScheme": [],
            "clawbacks": [],
            "interpretation": "本方案最终解释权归团体业务部及健康保险部。"
          },
          "pending": [],
          "productScope": [
            {
              "id": "cmx8dd1ot1g",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-11"
              },
              "op": "in",
              "value": [
                "回访成功"
              ]
            },
            {
              "id": "cmx8dfipo1h",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-12"
              },
              "op": "isTrue"
            },
            {
              "id": "cmx8dfiqk1i",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-14"
              },
              "op": "isTrue"
            },
            {
              "id": "cmx8dfirh1j",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-15"
              },
              "op": "isTrue"
            },
            {
              "id": "cmx8dfise1k",
              "field": {
                "kind": "dimension",
                "dimensionId": "NEW-05"
              },
              "op": "isFalse"
            }
          ],
          "policy": {
            "basis": "承保日"
          }
        },
        "strength": {},
        "relations": [],
        "updatedAt": "2026-11-30 10:35",
        "updatedBy": "韩雪（北京分公司团体业务部）"
      }
    },
    {
      "targets": [
        {
          "label": "合格准客户目标",
          "value": 1147,
          "unit": "户"
        },
        {
          "label": "参与投标项目目标",
          "value": 128,
          "unit": "个"
        }
      ],
      "attachments": [
        {
          "name": "附件1：团险渠道2025年四季度短险备战支持政策.pdf",
          "kind": "签报",
          "by": "韩雪",
          "at": "2026-11-30 10:27"
        }
      ],
      "name": "团险渠道2025年四季度短险备战支持政策（北京承接）",
      "orgId": "BR-01",
      "channel": "团险",
      "periodStart": "2025-10-01",
      "periodEnd": "2025-12-31",
      "goal": "总部下发35家分公司，北京承接目标为合格准客户1147户、参与投标128个。全国前500个投标、前200个中标。北京请示列客户积累14.94万元、投标12.4万元，培训未单列。",
      "id": "M-BJ-GROUP-2025Q4",
      "code": "ZF-BR-01-202510-01",
      "createdBy": "韩雪（北京分公司团体业务部）",
      "createdAt": "2026-11-30 10:17",
      "rules": {
        "version": 1,
        "carrier": {
          "id": "MR-M-BJ-GROUP-2025Q4",
          "code": "（提交立项时生成）",
          "status": "draft",
          "version": 1,
          "updatedAt": "",
          "updatedBy": "",
          "basic": {
            "name": "",
            "category": "BD",
            "subCategory": "",
            "channel": "团险",
            "initiatorLevel": "分公司",
            "orgId": "BR-01",
            "undertake": "01",
            "periodStart": "2025-10-01",
            "periodEnd": "2025-12-31",
            "milestones": [],
            "budgetSubject": null,
            "budgetAmount": null,
            "targets": [],
            "orgBasis": "latest"
          },
          "participants": {
            "objectType": "person",
            "scopes": [
              {
                "id": "self",
                "relation": "self"
              }
            ],
            "orgScope": [],
            "population": {
              "mode": "rule"
            },
            "eligibility": {
              "id": "g-MR-M-BJ-GROUP-2025Q4",
              "logic": "and",
              "items": []
            }
          },
          "measures": [],
          "rewards": [],
          "settlement": {
            "method": null,
            "channels": [
              "预算划拨"
            ],
            "tax": "合并佣金计税",
            "taxConfirmed": false,
            "evidence": [],
            "schemeCap": {
              "enabled": false,
              "base": "budget",
              "overflow": null
            },
            "relations": [],
            "crossSchemePolicy": null,
            "crossScheme": [],
            "clawbacks": [],
            "interpretation": "总公司团体业务部／战略客户部负责解释。"
          },
          "pending": []
        },
        "strength": {
          "channels": "lock"
        },
        "relations": [],
        "updatedAt": "2026-11-30 10:35",
        "updatedBy": "韩雪（北京分公司团体业务部）"
      }
    }
  ],
  "schemes": [
    {
      "id": "S-mx8ctf7ac",
      "code": "（提交立项时生成）",
      "status": "draft",
      "version": 1,
      "updatedAt": "2026-11-30 10:38",
      "updatedBy": "韩雪（北京分公司团体业务部）",
      "basic": {
        "name": "大单支持奖",
        "category": "BD",
        "subCategory": "BD-01",
        "channel": "团险",
        "initiatorLevel": "分公司",
        "orgId": "BR-01",
        "undertake": "01",
        "periodStart": "2026-01-01",
        "periodEnd": "2026-01-31",
        "milestones": [],
        "budgetSubject": "11500010 激励推动费",
        "budgetAmount": null,
        "targets": [],
        "orgBasis": "latest",
        "budgetSubjectFollowsCategory": true,
        "note": "逐张承保职域保单按首年期交保费计奖，10万至不足30万按1%，30万至不足50万按2%，50万及以上按3%。可与首爆冲刺奖兼得。 兑现当月合并工资计税，在职为前提（兑现滞后例外）。回访闭环，排除犹豫期撤减保、自保互保、拆挂单及公示前应剔除的退保保单。",
        "sharedBudget": {
          "id": "budgetmx8d4gno14",
          "name": "职域首月冲刺两奖共享预算",
          "amount": 981000,
          "masterId": "M-BJ-GROUP-202601"
        },
        "parentObjective": {
          "masterId": "M-BJ-GROUP-202601",
          "lines": [
            "职域首年期交保费1000万元，其中团体业务部600万元、健康保险部400万元。共享预算98.1万元，其中团体业务部58.86万元（合同30万、代理28.86万），健康保险部39.24万元（合同30万、代理9.24万）。两种合同身份的预算可在总额度内调剂。",
            "职域首年期交保费 10,000,000元",
            "团体业务部职域首年期交保费 6,000,000元",
            "健康保险部职域首年期交保费 4,000,000元"
          ]
        },
        "noTarget": false
      },
      "participants": {
        "objectType": "person",
        "scopes": [
          {
            "id": "self",
            "relation": "self"
          }
        ],
        "orgScope": [],
        "population": {
          "mode": "rule"
        },
        "eligibility": {
          "id": "gmx8ctf7ad",
          "logic": "and",
          "items": []
        }
      },
      "measures": [
        {
          "id": "m1",
          "source": {
            "indicatorId": "IDX-01",
            "slices": {}
          },
          "filters": [
            {
              "id": "fx-m1-basis",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-27"
              },
              "op": "eq",
              "value": "承保日",
              "fixed": "basis"
            },
            {
              "id": "c85",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-12"
              },
              "op": "isTrue"
            },
            {
              "id": "pd-m1-D04-11",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-11"
              },
              "op": "in",
              "value": [
                "回访成功"
              ],
              "fixed": "prod",
              "master": "product:cmx8dd1ot1g"
            },
            {
              "id": "pd-m1-D04-14",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-14"
              },
              "op": "isTrue",
              "fixed": "prod",
              "master": "product:cmx8dfiqk1i"
            },
            {
              "id": "pd-m1-D04-15",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-15"
              },
              "op": "isTrue",
              "fixed": "prod",
              "master": "product:cmx8dfirh1j"
            },
            {
              "id": "pd-m1-NEW-05",
              "field": {
                "kind": "dimension",
                "dimensionId": "NEW-05"
              },
              "op": "isFalse",
              "fixed": "prod",
              "master": "product:cmx8dfise1k"
            }
          ],
          "scopeId": "self",
          "aggregate": "sum",
          "unitLabel": "元",
          "dataStatus": "pending",
          "ref": {
            "id": "CI004",
            "version": 1,
            "name": "有效首年期交保费"
          }
        }
      ],
      "rewards": [
        {
          "id": "rmx8cueg3f",
          "name": "大单支持奖",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "scheme"
          },
          "eligibility": [],
          "standard": {
            "mode": "tier",
            "keys": [
              {
                "kind": "measure",
                "measureId": "m1"
              }
            ],
            "method": "highest",
            "rows": [
              {
                "id": "tmx8cut7zg",
                "ranges": [
                  {
                    "min": 100000,
                    "max": 300000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "rate",
                  "value": {
                    "kind": "single",
                    "value": 0.01
                  },
                  "base": {
                    "kind": "measure",
                    "measureId": "m1"
                  }
                },
                "followRateBasis": true
              },
              {
                "id": "tmx8cxmnvi",
                "ranges": [
                  {
                    "min": 300000,
                    "max": 500000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "rate",
                  "value": {
                    "kind": "single",
                    "value": 0.02
                  },
                  "base": {
                    "kind": "measure",
                    "measureId": "m1"
                  }
                },
                "followRateBasis": true
              },
              {
                "id": "tmx8cxn2oj",
                "ranges": [
                  {
                    "min": 500000,
                    "max": null,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "rate",
                  "value": {
                    "kind": "single",
                    "value": 0.03
                  },
                  "base": {
                    "kind": "measure",
                    "measureId": "m1"
                  }
                },
                "followRateBasis": true
              }
            ]
          },
          "controls": [],
          "calculationGrain": "policy"
        }
      ],
      "settlement": {
        "method": null,
        "channels": [],
        "tax": "合并佣金计税",
        "taxConfirmed": false,
        "evidence": [],
        "schemeCap": {
          "enabled": false,
          "base": "budget",
          "overflow": null
        },
        "relations": [],
        "crossSchemePolicy": null,
        "crossScheme": [],
        "clawbacks": [
          {
            "id": "cbmx8ctf7ae",
            "trigger": "离职/解约",
            "action": "未兑现部分不予兑现",
            "note": "依据：管理办法，以在职为前提",
            "preset": true
          }
        ],
        "interpretation": "本方案最终解释权归团体业务部及健康保险部。"
      },
      "pending": [
        {
          "id": "pmx8djp9924",
          "kind": "definition",
          "path": "basic",
          "text": "指标问题｜逐张保单的职域标识、犹豫期减保、挂单和公示前退保需统一清单与日期。系统功能问题｜随工资合并计税渠道及兑现滞后离职例外待核，保持草稿。"
        }
      ],
      "productScope": [
        {
          "id": "mr-cmx8dd1ot1g",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-11"
          },
          "op": "in",
          "value": [
            "回访成功"
          ],
          "master": "product:cmx8dd1ot1g"
        },
        {
          "id": "mr-cmx8dfipo1h",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-12"
          },
          "op": "isTrue",
          "master": "product:cmx8dfipo1h"
        },
        {
          "id": "mr-cmx8dfiqk1i",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-14"
          },
          "op": "isTrue",
          "master": "product:cmx8dfiqk1i"
        },
        {
          "id": "mr-cmx8dfirh1j",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-15"
          },
          "op": "isTrue",
          "master": "product:cmx8dfirh1j"
        },
        {
          "id": "mr-cmx8dfise1k",
          "field": {
            "kind": "dimension",
            "dimensionId": "NEW-05"
          },
          "op": "isFalse",
          "master": "product:cmx8dfise1k"
        }
      ],
      "policy": {
        "basis": "承保日"
      },
      "masterRules": {
        "masterId": "M-BJ-GROUP-202601",
        "version": 1,
        "overrides": {},
        "independentChannels": true
      }
    },
    {
      "id": "S-mx8ctelj9",
      "code": "（提交立项时生成）",
      "status": "draft",
      "version": 1,
      "updatedAt": "2026-11-30 10:38",
      "updatedBy": "韩雪（北京分公司团体业务部）",
      "basic": {
        "name": "首爆冲刺奖",
        "category": "BD",
        "subCategory": "BD-01",
        "channel": "团险",
        "initiatorLevel": "分公司",
        "orgId": "BR-01",
        "undertake": "01",
        "periodStart": "2026-01-01",
        "periodEnd": "2026-01-31",
        "milestones": [
          {
            "id": "ms-1",
            "name": "首周承保",
            "kind": "range",
            "start": "2026-01-01",
            "end": "2026-01-07"
          },
          {
            "id": "ms-2",
            "name": "后段承保",
            "kind": "range",
            "start": "2026-01-08",
            "end": "2026-01-31"
          }
        ],
        "budgetSubject": "11500010 激励推动费",
        "budgetAmount": null,
        "targets": [],
        "orgBasis": "latest",
        "budgetSubjectFollowsCategory": true,
        "note": "按承保日、职域首年期交保费累计。1月1日至7日乘1.2；8日至31日个人3万元保单达到3件及以上乘1.2，两阶段分别计算不重复。5/10/30/50/100万元分别奖励2000/6000/21000/45000/100000元，100万以上每增加10万加8000元。与大单支持奖可兼得。 兑现当月合并工资计税，在职为前提（兑现滞后例外）。回访闭环，排除犹豫期撤减保、自保互保、拆挂单及公示前应剔除的退保保单。",
        "sharedBudget": {
          "id": "budgetmx8d4gno14",
          "name": "职域首月冲刺两奖共享预算",
          "amount": 981000,
          "masterId": "M-BJ-GROUP-202601"
        },
        "parentObjective": {
          "masterId": "M-BJ-GROUP-202601",
          "lines": [
            "职域首年期交保费1000万元，其中团体业务部600万元、健康保险部400万元。共享预算98.1万元，其中团体业务部58.86万元（合同30万、代理28.86万），健康保险部39.24万元（合同30万、代理9.24万）。两种合同身份的预算可在总额度内调剂。",
            "职域首年期交保费 10,000,000元",
            "团体业务部职域首年期交保费 6,000,000元",
            "健康保险部职域首年期交保费 4,000,000元"
          ]
        },
        "noTarget": false
      },
      "participants": {
        "objectType": "person",
        "scopes": [
          {
            "id": "self",
            "relation": "self"
          }
        ],
        "orgScope": [],
        "population": {
          "mode": "rule"
        },
        "eligibility": {
          "id": "gmx8ctelja",
          "logic": "and",
          "items": []
        }
      },
      "measures": [
        {
          "id": "m1",
          "source": {
            "indicatorId": "IDX-01",
            "slices": {}
          },
          "filters": [
            {
              "id": "fx-m1-basis",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-27"
              },
              "op": "eq",
              "value": "承保日",
              "fixed": "basis"
            },
            {
              "id": "c85",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-12"
              },
              "op": "isTrue"
            },
            {
              "id": "pd-m1-D04-11",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-11"
              },
              "op": "in",
              "value": [
                "回访成功"
              ],
              "fixed": "prod",
              "master": "product:cmx8dd1ot1g"
            },
            {
              "id": "pd-m1-D04-14",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-14"
              },
              "op": "isTrue",
              "fixed": "prod",
              "master": "product:cmx8dfiqk1i"
            },
            {
              "id": "pd-m1-D04-15",
              "field": {
                "kind": "dimension",
                "dimensionId": "D04-15"
              },
              "op": "isTrue",
              "fixed": "prod",
              "master": "product:cmx8dfirh1j"
            },
            {
              "id": "pd-m1-NEW-05",
              "field": {
                "kind": "dimension",
                "dimensionId": "NEW-05"
              },
              "op": "isFalse",
              "fixed": "prod",
              "master": "product:cmx8dfise1k"
            }
          ],
          "scopeId": "self",
          "aggregate": "sum",
          "unitLabel": "元",
          "dataStatus": "pending",
          "ref": {
            "id": "CI004",
            "version": 1,
            "name": "有效首年期交保费"
          }
        },
        {
          "id": "m2",
          "source": {
            "indicatorId": "COMPOSITE",
            "slices": {},
            "formula": "每满(取大([有效首年期交保费] － 1000000, 0), 100000)",
            "formulaResult": "num",
            "formulaRefVersions": {
              "有效首年期交保费": 1
            },
            "formulaRefs": {
              "有效首年期交保费": "CI004"
            }
          },
          "filters": [],
          "scopeId": "self",
          "aggregate": "sum",
          "unitLabel": "倍",
          "dataStatus": "pending",
          "ref": {
            "id": "CI-BJ-GROUP-STEP",
            "version": 1,
            "name": "北京团险·超百万每满十万元倍数"
          }
        },
        {
          "id": "m3",
          "source": {
            "indicatorId": "COMPOSITE",
            "slices": {},
            "formula": "件数([单件期交保费] ≥ 30000)",
            "formulaResult": "num",
            "formulaRefVersions": {},
            "formulaRefs": {
              "单件期交保费": "IDX-64"
            }
          },
          "filters": [],
          "scopeId": "self",
          "aggregate": "sum",
          "unitLabel": "件",
          "dataStatus": "pending",
          "ref": {
            "id": "CI-BJ-GROUP-POLICIES",
            "version": 1,
            "name": "单件期交满三万元的保单件数"
          }
        }
      ],
      "rewards": [
        {
          "id": "rmx8d0dt2l",
          "name": "首周冲刺（1月1日至7日）",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "milestone",
            "milestoneId": "ms-1",
            "registryId": "sp1"
          },
          "eligibility": [],
          "standard": {
            "mode": "tier",
            "keys": [
              {
                "kind": "measure",
                "measureId": "m1"
              }
            ],
            "method": "highest",
            "rows": [
              {
                "id": "tmx8d195am",
                "ranges": [
                  {
                    "min": 50000,
                    "max": 100000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 2000
                  }
                }
              },
              {
                "id": "tmx8d1agio",
                "ranges": [
                  {
                    "min": 100000,
                    "max": 300000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 6000
                  }
                }
              },
              {
                "id": "tmx8d1akop",
                "ranges": [
                  {
                    "min": 300000,
                    "max": 500000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 21000
                  }
                }
              },
              {
                "id": "tmx8d1aq0q",
                "ranges": [
                  {
                    "min": 500000,
                    "max": 1000000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 45000
                  }
                }
              },
              {
                "id": "tmx8d1au6r",
                "ranges": [
                  {
                    "min": 1000000,
                    "max": null,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 100000
                  }
                }
              }
            ]
          },
          "controls": [
            {
              "id": "xmx8d9knp18",
              "type": "coefficient",
              "label": "首周承保加成",
              "value": 1.2,
              "when": {
                "id": "gmx8d9kyj1a",
                "logic": "and",
                "items": [
                  {
                    "id": "cmx8db52p1b",
                    "field": {
                      "kind": "measure",
                      "measureId": "m1"
                    },
                    "op": "gte",
                    "value": 50000
                  }
                ]
              }
            }
          ]
        },
        {
          "id": "rmx8d1b2as",
          "name": "后段冲刺（1月8日至31日）",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "milestone",
            "milestoneId": "ms-2",
            "registryId": "sp2"
          },
          "eligibility": [],
          "standard": {
            "mode": "tier",
            "keys": [
              {
                "kind": "measure",
                "measureId": "m1"
              }
            ],
            "method": "highest",
            "rows": [
              {
                "id": "tmx8d1byxt",
                "ranges": [
                  {
                    "min": 50000,
                    "max": 100000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 2000
                  }
                }
              },
              {
                "id": "tmx8d1cefv",
                "ranges": [
                  {
                    "min": 100000,
                    "max": 300000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 6000
                  }
                }
              },
              {
                "id": "tmx8d1cicw",
                "ranges": [
                  {
                    "min": 300000,
                    "max": 500000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 21000
                  }
                }
              },
              {
                "id": "tmx8d1co5x",
                "ranges": [
                  {
                    "min": 500000,
                    "max": 1000000,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 45000
                  }
                }
              },
              {
                "id": "tmx8d1csby",
                "ranges": [
                  {
                    "min": 1000000,
                    "max": null,
                    "bounds": "[)"
                  }
                ],
                "output": {
                  "type": "amount",
                  "value": {
                    "kind": "single",
                    "value": 100000
                  }
                }
              }
            ]
          },
          "controls": [
            {
              "id": "xmx8dfjpp1m",
              "type": "coefficient",
              "label": "后段3万元保单满3件加成",
              "value": 1.2,
              "when": {
                "id": "gmx8dfk0i1o",
                "logic": "and",
                "items": [
                  {
                    "id": "cmx8dfk5t1p",
                    "field": {
                      "kind": "measure",
                      "measureId": "m3"
                    },
                    "op": "gte",
                    "value": 3
                  }
                ]
              }
            }
          ]
        },
        {
          "id": "rmx8d9ih815",
          "name": "首周超百万递增部分",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "milestone",
            "milestoneId": "ms-1",
            "registryId": "sp1"
          },
          "eligibility": [],
          "standard": {
            "mode": "fixed",
            "output": {
              "type": "unitPrice",
              "value": {
                "kind": "single",
                "value": 8000
              },
              "qty": {
                "kind": "measure",
                "measureId": "m2"
              }
            }
          },
          "controls": [
            {
              "id": "xmx8dbqf91c",
              "type": "coefficient",
              "label": "首周承保加成",
              "value": 1.2,
              "when": {
                "id": "gmx8dbqpu1e",
                "logic": "and",
                "items": [
                  {
                    "id": "cmx8dbqts1f",
                    "field": {
                      "kind": "measure",
                      "measureId": "m2"
                    },
                    "op": "gte",
                    "value": 1
                  }
                ]
              }
            }
          ]
        },
        {
          "id": "rmx8d9jl116",
          "name": "后段超百万递增部分",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "milestone",
            "milestoneId": "ms-2",
            "registryId": "sp2"
          },
          "eligibility": [],
          "standard": {
            "mode": "fixed",
            "output": {
              "type": "unitPrice",
              "value": {
                "kind": "single",
                "value": 8000
              },
              "qty": {
                "kind": "measure",
                "measureId": "m2"
              }
            }
          },
          "controls": [
            {
              "id": "xmx8dfmiz1q",
              "type": "coefficient",
              "label": "后段3万元保单满3件加成",
              "value": 1.2,
              "when": {
                "id": "gmx8dfmtd1s",
                "logic": "and",
                "items": [
                  {
                    "id": "cmx8dfmxj1t",
                    "field": {
                      "kind": "measure",
                      "measureId": "m3"
                    },
                    "op": "gte",
                    "value": 3
                  }
                ]
              }
            }
          ]
        }
      ],
      "settlement": {
        "method": null,
        "channels": [],
        "tax": "合并佣金计税",
        "taxConfirmed": false,
        "evidence": [],
        "schemeCap": {
          "enabled": false,
          "base": "budget",
          "overflow": null
        },
        "relations": [],
        "crossSchemePolicy": null,
        "crossScheme": [],
        "clawbacks": [
          {
            "id": "cbmx8cteljb",
            "trigger": "离职/解约",
            "action": "未兑现部分不予兑现",
            "note": "依据：管理办法，以在职为前提",
            "preset": true
          }
        ],
        "interpretation": "本方案最终解释权归团体业务部及健康保险部。"
      },
      "pending": [
        {
          "id": "pmx8djou723",
          "kind": "definition",
          "path": "basic",
          "text": "指标问题｜首年期交保费、后段单件期交保费须能限定职域；挂单、犹豫期减保、公示前退保、因兑现滞后离职需核定来源。系统功能问题｜工资随薪合并计税、按两部门和合同身份预算调剂，尚无完整对应配置。"
        }
      ],
      "statPeriods": [
        {
          "id": "sp1",
          "spec": {
            "mode": "milestone",
            "milestoneId": "ms-1"
          }
        },
        {
          "id": "sp2",
          "spec": {
            "mode": "milestone",
            "milestoneId": "ms-2"
          }
        }
      ],
      "productScope": [
        {
          "id": "mr-cmx8dd1ot1g",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-11"
          },
          "op": "in",
          "value": [
            "回访成功"
          ],
          "master": "product:cmx8dd1ot1g"
        },
        {
          "id": "mr-cmx8dfipo1h",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-12"
          },
          "op": "isTrue",
          "master": "product:cmx8dfipo1h"
        },
        {
          "id": "mr-cmx8dfiqk1i",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-14"
          },
          "op": "isTrue",
          "master": "product:cmx8dfiqk1i"
        },
        {
          "id": "mr-cmx8dfirh1j",
          "field": {
            "kind": "dimension",
            "dimensionId": "D04-15"
          },
          "op": "isTrue",
          "master": "product:cmx8dfirh1j"
        },
        {
          "id": "mr-cmx8dfise1k",
          "field": {
            "kind": "dimension",
            "dimensionId": "NEW-05"
          },
          "op": "isFalse",
          "master": "product:cmx8dfise1k"
        }
      ],
      "policy": {
        "basis": "承保日"
      },
      "masterRules": {
        "masterId": "M-BJ-GROUP-202601",
        "version": 1,
        "overrides": {},
        "independentChannels": true
      }
    },
    {
      "id": "S-mx8ctdy06",
      "code": "（提交立项时生成）",
      "status": "draft",
      "version": 1,
      "updatedAt": "2026-11-30 10:41",
      "updatedBy": "韩雪（北京分公司团体业务部）",
      "basic": {
        "name": "队伍启动培训支持",
        "category": "BD",
        "subCategory": "BD-02",
        "channel": "团险",
        "initiatorLevel": "分公司",
        "orgId": "BR-01",
        "undertake": "01",
        "periodStart": "2025-10-01",
        "periodEnd": "2025-12-25",
        "milestones": [],
        "budgetSubject": "11500010 激励推动费",
        "budgetAmount": null,
        "targets": [],
        "orgBasis": "latest",
        "budgetSubjectFollowsCategory": true,
        "note": "每家分公司一次，围绕短险业务模式、产品、销售技能开展面授。按每名参训人员300元，以TMS、签到、照片、通报、课件及承诺书审核，次月增加分公司预算。总部培训总预算56万，北京单列额度待确认。 按总部政策超预算同比例调减。",
        "parentObjective": {
          "masterId": "M-BJ-GROUP-2025Q4",
          "lines": [
            "总部下发35家分公司，北京承接目标为合格准客户1147户、参与投标128个。全国前500个投标、前200个中标。北京请示列客户积累14.94万元、投标12.4万元，培训未单列。",
            "合格准客户目标 1,147户",
            "参与投标项目目标 128个"
          ]
        },
        "noTarget": false
      },
      "participants": {
        "objectType": "org",
        "scopes": [
          {
            "id": "self",
            "relation": "self"
          }
        ],
        "orgScope": [
          "BR-01"
        ],
        "population": {
          "mode": "rule"
        },
        "eligibility": {
          "id": "gmx8ctdy07",
          "logic": "and",
          "items": []
        },
        "orgLevel": "分公司"
      },
      "measures": [],
      "rewards": [
        {
          "id": "rmx8d4gbu13",
          "name": "面授参训人员支持",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "scheme"
          },
          "eligibility": [],
          "standard": {
            "mode": "fixed",
            "output": {
              "type": "unitPrice",
              "value": {
                "kind": "single",
                "value": 300
              },
              "qty": {
                "kind": "measure",
                "measureId": ""
              }
            }
          },
          "controls": []
        }
      ],
      "settlement": {
        "method": null,
        "channels": [
          "预算划拨"
        ],
        "tax": "合并佣金计税",
        "taxConfirmed": false,
        "evidence": [
          "系统流水",
          "签到表",
          "现场照片",
          "PPT"
        ],
        "schemeCap": {
          "enabled": false,
          "base": "budget",
          "overflow": null
        },
        "relations": [],
        "crossSchemePolicy": null,
        "crossScheme": [],
        "clawbacks": [],
        "interpretation": "总公司团体业务部／战略客户部负责解释。",
        "evidenceNote": "TMS记录、培训签到表、培训照片、培训通报、培训课件、销售人员承诺书。由总公司团体业务部审核北京分公司的单次面授，实施次月预算划拨。"
      },
      "pending": [
        {
          "id": "pmx8djof922",
          "kind": "definition",
          "path": "basic",
          "text": "指标问题｜须TMS审核的三主题面授、签到和去重参训人员清单，结训人数不等于参训人数。总部56万元为全国预算，北京单列额度待核。系统功能问题｜每分公司一次、以实际培训月的次月划拨待联动核验。"
        }
      ],
      "masterRules": {
        "masterId": "M-BJ-GROUP-2025Q4",
        "version": 1,
        "overrides": {},
        "independentChannels": true
      }
    },
    {
      "id": "S-mx8ctd883",
      "code": "（提交立项时生成）",
      "status": "draft",
      "version": 1,
      "updatedAt": "2026-11-30 10:41",
      "updatedBy": "韩雪（北京分公司团体业务部）",
      "basic": {
        "name": "投标业务专项支持",
        "category": "BD",
        "subCategory": "BD-03",
        "channel": "团险",
        "initiatorLevel": "分公司",
        "orgId": "BR-01",
        "undertake": "01",
        "periodStart": "2025-10-01",
        "periodEnd": "2025-12-31",
        "milestones": [],
        "budgetSubject": "11500010 激励推动费",
        "budgetAmount": 124000,
        "targets": [],
        "orgBasis": "latest",
        "budgetSubjectFollowsCategory": true,
        "note": "正式应标，全国前500个投标各500元，北京目标128个，未达目标按80%；全国前200个中标额外1500元，中标不折比。排除政保类及供应商遴选，须有应标资料和正式中标结果。12月25日及以前投标先付80%，剩余按最终目标补齐。12月26日起投标期末兑现；12月26日至次年1月31日中标，次年2月兑现。 按总部政策超预算同比例调减。",
        "parentObjective": {
          "masterId": "M-BJ-GROUP-2025Q4",
          "lines": [
            "总部下发35家分公司，北京承接目标为合格准客户1147户、参与投标128个。全国前500个投标、前200个中标。北京请示列客户积累14.94万元、投标12.4万元，培训未单列。",
            "合格准客户目标 1,147户",
            "参与投标项目目标 128个"
          ]
        },
        "noTarget": false
      },
      "participants": {
        "objectType": "org",
        "scopes": [
          {
            "id": "self",
            "relation": "self"
          }
        ],
        "orgScope": [
          "BR-01"
        ],
        "population": {
          "mode": "rule"
        },
        "eligibility": {
          "id": "gmx8ctd884",
          "logic": "and",
          "items": []
        },
        "orgLevel": "分公司"
      },
      "measures": [],
      "rewards": [
        {
          "id": "rmx8d4fqr11",
          "name": "已应标项目补贴",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "scheme"
          },
          "eligibility": [],
          "standard": {
            "mode": "fixed",
            "output": {
              "type": "unitPrice",
              "value": {
                "kind": "single",
                "value": 500
              },
              "qty": {
                "kind": "measure",
                "measureId": ""
              }
            }
          },
          "controls": [
            {
              "id": "xmx8djmgt1y",
              "type": "coefficient",
              "label": "北京有效应标项目达标折比",
              "value": 1,
              "table": [
                {
                  "range": {
                    "min": null,
                    "max": 128,
                    "bounds": "[)"
                  },
                  "factor": 0.8
                },
                {
                  "range": {
                    "min": 128,
                    "max": null,
                    "bounds": "[)"
                  },
                  "factor": 1
                }
              ]
            }
          ]
        },
        {
          "id": "rmx8d4g1612",
          "name": "中标项目追加补贴",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "scheme"
          },
          "eligibility": [],
          "standard": {
            "mode": "fixed",
            "output": {
              "type": "unitPrice",
              "value": {
                "kind": "single",
                "value": 1500
              },
              "qty": {
                "kind": "measure",
                "measureId": ""
              }
            }
          },
          "controls": []
        }
      ],
      "settlement": {
        "method": null,
        "channels": [
          "预算划拨"
        ],
        "tax": "合并佣金计税",
        "taxConfirmed": false,
        "evidence": [
          "系统流水"
        ],
        "schemeCap": {
          "enabled": true,
          "base": "budget",
          "overflow": null
        },
        "relations": [],
        "crossSchemePolicy": null,
        "crossScheme": [],
        "clawbacks": [],
        "interpretation": "总公司团体业务部／战略客户部负责解释。",
        "evidenceNote": "应标文件提交凭证、招标材料、正式公开中标结果、总部核定的全国前500个应标及前200个中标清单。"
      },
      "pending": [
        {
          "id": "pmx8djo0921",
          "kind": "definition",
          "path": "basic",
          "text": "指标问题｜需应标提交、正式中标项目清单，剔除政保、供应商遴选，并核定项目编号及跨渠道归属。系统功能问题｜北京单机构数据无法核验全国首500/200名、跨年中标与两批预付补差。中标每项目1500元单独计奖，不折比。"
        }
      ],
      "masterRules": {
        "masterId": "M-BJ-GROUP-2025Q4",
        "version": 1,
        "overrides": {},
        "independentChannels": true
      }
    },
    {
      "id": "S-mx8ctcjy0",
      "code": "（提交立项时生成）",
      "status": "draft",
      "version": 1,
      "updatedAt": "2026-11-30 10:41",
      "updatedBy": "韩雪（北京分公司团体业务部）",
      "basic": {
        "name": "短险客户积累支持",
        "category": "BD",
        "subCategory": "BD-03",
        "channel": "团险",
        "initiatorLevel": "分公司",
        "orgId": "BR-01",
        "undertake": "01",
        "periodStart": "2025-10-01",
        "periodEnd": "2025-12-25",
        "milestones": [],
        "budgetSubject": "11500010 激励推动费",
        "budgetAmount": 149400,
        "targets": [],
        "orgBasis": "latest",
        "budgetSubjectFollowsCategory": true,
        "note": "限通过核保报价平台且经核保审批的万元及以上准客户，按客户去重。2024-01-01至2025-09-30有万元及以上承保记录为续保，每户100元；其余新增每户200元。合计达到北京目标1147户全额兑现，未达按80%。方案结束后增加分公司预算。 按总部政策超预算同比例调减。",
        "parentObjective": {
          "masterId": "M-BJ-GROUP-2025Q4",
          "lines": [
            "总部下发35家分公司，北京承接目标为合格准客户1147户、参与投标128个。全国前500个投标、前200个中标。北京请示列客户积累14.94万元、投标12.4万元，培训未单列。",
            "合格准客户目标 1,147户",
            "参与投标项目目标 128个"
          ]
        },
        "noTarget": false
      },
      "participants": {
        "objectType": "org",
        "scopes": [
          {
            "id": "self",
            "relation": "self"
          }
        ],
        "orgScope": [
          "BR-01"
        ],
        "population": {
          "mode": "rule"
        },
        "eligibility": {
          "id": "gmx8ctcjy1",
          "logic": "and",
          "items": []
        },
        "orgLevel": "分公司"
      },
      "measures": [],
      "rewards": [
        {
          "id": "rmx8d4f57z",
          "name": "续保准客户（核保报价核定）",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "scheme"
          },
          "eligibility": [],
          "standard": {
            "mode": "fixed",
            "output": {
              "type": "unitPrice",
              "value": {
                "kind": "single",
                "value": 100
              },
              "qty": {
                "kind": "measure",
                "measureId": ""
              }
            }
          },
          "controls": [
            {
              "id": "xmx8djlcu1u",
              "type": "coefficient",
              "label": "北京合格准客户总数达标折比",
              "value": 1,
              "table": [
                {
                  "range": {
                    "min": null,
                    "max": 1147,
                    "bounds": "[)"
                  },
                  "factor": 0.8
                },
                {
                  "range": {
                    "min": 1147,
                    "max": null,
                    "bounds": "[)"
                  },
                  "factor": 1
                }
              ]
            }
          ]
        },
        {
          "id": "rmx8d4fg410",
          "name": "新增准客户（核保报价核定）",
          "flags": {
            "basicLawBenefit": false,
            "promotionAssessment": false,
            "achievementRate": false,
            "costBase": false
          },
          "period": {
            "mode": "scheme"
          },
          "eligibility": [],
          "standard": {
            "mode": "fixed",
            "output": {
              "type": "unitPrice",
              "value": {
                "kind": "single",
                "value": 200
              },
              "qty": {
                "kind": "measure",
                "measureId": ""
              }
            }
          },
          "controls": [
            {
              "id": "xmx8djlxc1w",
              "type": "coefficient",
              "label": "北京合格准客户总数达标折比",
              "value": 1,
              "table": [
                {
                  "range": {
                    "min": null,
                    "max": 1147,
                    "bounds": "[)"
                  },
                  "factor": 0.8
                },
                {
                  "range": {
                    "min": 1147,
                    "max": null,
                    "bounds": "[)"
                  },
                  "factor": 1
                }
              ]
            }
          ]
        }
      ],
      "settlement": {
        "method": null,
        "channels": [
          "预算划拨"
        ],
        "tax": "合并佣金计税",
        "taxConfirmed": false,
        "evidence": [
          "系统流水"
        ],
        "schemeCap": {
          "enabled": true,
          "base": "budget",
          "overflow": null
        },
        "relations": [],
        "crossSchemePolicy": null,
        "crossScheme": [],
        "clawbacks": [],
        "interpretation": "总公司团体业务部／战略客户部负责解释。",
        "evidenceNote": "核保报价平台审批记录、万元报价清单与历史承保客户核对表。以客户号识别新增及续保，同一客户去重。"
      },
      "pending": [
        {
          "id": "pmx8djnl020",
          "kind": "definition",
          "path": "basic",
          "text": "指标问题｜两笔单价均已配置；尚缺“经核保审批且报价短险保费≥1万元”的名单、历史万元承保判定及同一客户去重。确认后分别绑定新增、续保客户数量；两表的达标依据都绑定两类合计。不得用泛客户数替代。"
        }
      ],
      "masterRules": {
        "masterId": "M-BJ-GROUP-2025Q4",
        "version": 1,
        "overrides": {},
        "independentChannels": true
      }
    }
  ],
  "runtimes": [
    {
      "schemeId": "S-mx8ctcjy0",
      "masterId": "M-BJ-GROUP-2025Q4",
      "kind": "rule",
      "estimate": null,
      "reserved": 0,
      "occupied": 0,
      "accrued": 0,
      "settled": 0,
      "released": 0,
      "clawed": 0,
      "versions": [],
      "settledPeriods": [],
      "events": [
        {
          "time": "2026-11-30 10:18",
          "text": "创建子方案",
          "user": "韩雪（北京分公司团体业务部）"
        }
      ]
    },
    {
      "schemeId": "S-mx8ctd883",
      "masterId": "M-BJ-GROUP-2025Q4",
      "kind": "rule",
      "estimate": null,
      "reserved": 0,
      "occupied": 0,
      "accrued": 0,
      "settled": 0,
      "released": 0,
      "clawed": 0,
      "versions": [],
      "settledPeriods": [],
      "events": [
        {
          "time": "2026-11-30 10:18",
          "text": "创建子方案",
          "user": "韩雪（北京分公司团体业务部）"
        }
      ]
    },
    {
      "schemeId": "S-mx8ctdy06",
      "masterId": "M-BJ-GROUP-2025Q4",
      "kind": "rule",
      "estimate": null,
      "reserved": 0,
      "occupied": 0,
      "accrued": 0,
      "settled": 0,
      "released": 0,
      "clawed": 0,
      "versions": [],
      "settledPeriods": [],
      "events": [
        {
          "time": "2026-11-30 10:18",
          "text": "创建子方案",
          "user": "韩雪（北京分公司团体业务部）"
        }
      ]
    },
    {
      "schemeId": "S-mx8ctelj9",
      "masterId": "M-BJ-GROUP-202601",
      "kind": "rule",
      "estimate": null,
      "reserved": 0,
      "occupied": 0,
      "accrued": 0,
      "settled": 0,
      "released": 0,
      "clawed": 0,
      "versions": [],
      "settledPeriods": [],
      "events": [
        {
          "time": "2026-11-30 10:18",
          "text": "创建子方案",
          "user": "韩雪（北京分公司团体业务部）"
        }
      ]
    },
    {
      "schemeId": "S-mx8ctf7ac",
      "masterId": "M-BJ-GROUP-202601",
      "kind": "rule",
      "estimate": null,
      "reserved": 0,
      "occupied": 0,
      "accrued": 0,
      "settled": 0,
      "released": 0,
      "clawed": 0,
      "versions": [],
      "settledPeriods": [],
      "events": [
        {
          "time": "2026-11-30 10:18",
          "text": "创建子方案",
          "user": "韩雪（北京分公司团体业务部）"
        }
      ]
    }
  ],
  "indicators": [
    {
      "id": "CI-BJ-GROUP-POLICIES",
      "code": "JG-BJ-GROUP-POLICIES",
      "name": "单件期交满三万元的保单件数",
      "level": "org",
      "orgId": "BR-01",
      "owner": "u-bj-group",
      "status": "active",
      "version": 1,
      "def": {
        "source": {
          "indicatorId": "COMPOSITE",
          "slices": {},
          "formula": "件数([单件期交保费] ≥ 30000)",
          "formulaResult": "num",
          "formulaRefVersions": {},
          "formulaRefs": {
            "单件期交保费": "IDX-64"
          }
        },
        "filters": [],
        "aggregate": "sum",
        "unitLabel": "件",
        "dataStatus": "pending"
      },
      "history": [],
      "createdAt": "2026-11-30 10:29",
      "updatedAt": "2026-11-30 10:29",
      "updatedBy": "韩雪（北京分公司团体业务部）",
      "publishedAt": "2026-11-30 10:29"
    },
    {
      "id": "CI-BJ-GROUP-STEP",
      "code": "JG-BJ-GROUP-STEP",
      "name": "北京团险·超百万每满十万元倍数",
      "level": "org",
      "orgId": "BR-01",
      "owner": "u-bj-group",
      "status": "active",
      "version": 1,
      "def": {
        "source": {
          "indicatorId": "COMPOSITE",
          "slices": {},
          "formula": "每满(取大([有效首年期交保费] － 1000000, 0), 100000)",
          "formulaResult": "num",
          "formulaRefVersions": {
            "有效首年期交保费": 1
          },
          "formulaRefs": {
            "有效首年期交保费": "CI004"
          }
        },
        "filters": [],
        "aggregate": "sum",
        "unitLabel": "倍",
        "dataStatus": "pending"
      },
      "history": [],
      "createdAt": "2026-11-30 10:28",
      "updatedAt": "2026-11-30 10:28",
      "updatedBy": "韩雪（北京分公司团体业务部）",
      "publishedAt": "2026-11-30 10:28"
    }
  ]
};

export default records;

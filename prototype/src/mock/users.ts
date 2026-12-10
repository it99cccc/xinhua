/** 系统用户：按机构与岗位设置；账号来源为统一身份认证平台 */
import type { User } from '@/types/lifecycle';
import { completeTestDirectory } from './branchTesting';

// 河北分公司沿用 ORG-01 目录中已有的机构编号。
export const HEBEI_ORG = 'BR-05';
export const BEIJING_ORG = 'BR-01';
export const USERS: User[] = completeTestDirectory([
  { id: 'u-hb-1', name: '张晓', role: 'handler', orgId: 'HB', dept: '湖北分公司个险销售部', channel: '个险' },
  { id: 'u-hb-2', name: '刘洋', role: 'deptHead', orgId: 'HB', dept: '湖北分公司个险销售部', channel: '个险' },
  { id: 'u-hb-3', name: '李敏', role: 'finance', orgId: 'HB', dept: '湖北分公司财务部' },
  { id: 'u-hb-4', name: '王强', role: 'budget', orgId: 'HB', dept: '湖北分公司财务部' },
  { id: 'u-hb-5', name: '陈国华', role: 'leader', orgId: 'HB', dept: '湖北分公司总经理室' },
  { id: 'u-bj-group', name: '韩雪', role: 'handler', orgId: BEIJING_ORG, dept: '北京分公司团体业务部', channel: '团险' },
  { id: 'u-bj-health', name: '白露', role: 'handler', orgId: BEIJING_ORG, dept: '北京分公司健康保险部', channel: '团险' },
  { id: 'u-bj-dept', name: '于海', role: 'deptHead', orgId: BEIJING_ORG, dept: '北京分公司团体业务部', channel: '团险' },
  { id: 'u-bj-health-dept', name: '董梅', role: 'deptHead', orgId: BEIJING_ORG, dept: '北京分公司健康保险部', channel: '团险' },
  { id: 'u-bj-budget', name: '贾宁', role: 'budget', orgId: BEIJING_ORG, dept: '北京分公司财务部' },
  { id: 'u-bj-finance', name: '邹倩', role: 'finance', orgId: BEIJING_ORG, dept: '北京分公司财务部' },
  { id: 'u-bj-leader', name: '秦川', role: 'leader', orgId: BEIJING_ORG, dept: '北京分公司总经理室' },
  { id: 'u-hebei-handler', name: '石磊', role: 'handler', orgId: HEBEI_ORG, dept: '河北分公司银行渠道部', channel: '银代' },
  { id: 'u-hebei-deptHead', name: '崔勇', role: 'deptHead', orgId: HEBEI_ORG, dept: '河北分公司银行渠道部', channel: '银代' },
  { id: 'u-hebei-finance', name: '田静', role: 'finance', orgId: HEBEI_ORG, dept: '河北分公司财务部' },
  { id: 'u-hebei-budget', name: '侯军', role: 'budget', orgId: HEBEI_ORG, dept: '河北分公司财务部' },
  { id: 'u-hebei-leader', name: '邢志刚', role: 'leader', orgId: HEBEI_ORG, dept: '河北分公司总经理室' },
  { id: 'u-zj-1', name: '周婷', role: 'handler', orgId: 'ZJ-LS', dept: '浙江分公司丽水中心支公司个险销售部' },
  { id: 'u-nm-demo', name: '包文慧', role: 'handler', orgId: 'NM-HH', dept: '呼和浩特中支银保渠道', channel: '银代' },
  { id: 'u-nm-collect-demo', name: '苏日娜', role: 'handler', orgId: 'NM-HH', dept: '呼和浩特中支收展渠道', channel: '收展' },
  { id: 'u-zj-2', name: '沈立', role: 'deptHead', orgId: 'ZJ', dept: '浙江分公司个险销售部' },
  { id: 'u-zj-3', name: '吴芳', role: 'finance', orgId: 'ZJ', dept: '浙江分公司财务部' },
  { id: 'u-zj-4', name: '叶青', role: 'budget', orgId: 'ZJ', dept: '浙江分公司财务部' },
  { id: 'u-zj-5', name: '郑伟', role: 'leader', orgId: 'ZJ', dept: '浙江分公司总经理室' },
  { id: 'u-hq-1', name: '赵琳', role: 'handler', orgId: 'HQ', dept: '总公司个险销售部', channel: '个险' },
  { id: 'u-hq-2', name: '钱伟', role: 'deptHead', orgId: 'HQ', dept: '总公司个险销售部', channel: '个险' },
  { id: 'u-hq-3', name: '冯洁', role: 'finance', orgId: 'HQ', dept: '总公司财务部' },
  { id: 'u-hq-4', name: '孙涛', role: 'budget', orgId: 'HQ', dept: '总公司财务部' },
  { id: 'u-hq-5', name: '高建', role: 'leader', orgId: 'HQ', dept: '总公司总经理室' },
  { id: 'u-admin', name: '系统管理员', role: 'admin', orgId: 'HQ', dept: '总公司信息技术部' },
  { id: 'u-zj-group-review', name: '金晨', role: 'handler', orgId: 'ZJ', dept: '浙江分公司团险渠道', channel: '团险' },
  { id: 'u-zj-group-demo', name: '浙江团险经办', role: 'handler', orgId: 'ZJ', dept: '浙江分公司团险渠道', channel: '团险' },
  { id: 'u-nm-person-review', name: '郝强', role: 'handler', orgId: 'NM-HH', dept: '呼和浩特中支个险渠道', channel: '个险' },
  { id: 'u-hq-review', name: '梁颖', role: 'handler', orgId: 'HQ', dept: '总公司渠道部' },
  { id: 'u-zj-person-review', name: '陈思远', role: 'handler', orgId: 'ZJ', dept: '浙江分公司个险销售部', channel: '个险' },
]);

const directoryById = new Map(USERS.map(user => [user.id, user]));
export const userOf = (id?: string) => id ? directoryById.get(id) : undefined;
export const userLabel = (id?: string) => { const u = userOf(id); return u ? `${u.name}（${u.dept}）` : '—'; };

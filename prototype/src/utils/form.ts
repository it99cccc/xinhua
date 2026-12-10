/** 表单与页签的统一处理：校验、弹窗打开时重置、页签参数回退 */
import type { FormInstance } from 'antd';

/**
 * 表单校验：通过时返回表单值；未通过时由表单自身提示错误，返回 undefined（不向外抛出）。
 * 用法：const v = await validate(form); if (!v) return;
 */
export async function validate<T = Record<string, unknown>>(form: FormInstance<T>): Promise<T | undefined> {
  try {
    return await form.validateFields();
  } catch (e) {
    if (e && typeof e === 'object' && 'errorFields' in e) return undefined;
    throw e;
  }
}

/** 打开弹窗前重置表单并带入初始值，避免残留上一次的输入 */
export function openForm<T>(form: FormInstance<T>, values?: Parameters<FormInstance<T>['setFieldsValue']>[0]) {
  form.resetFields();
  if (values) form.setFieldsValue(values);
}

/** 页签参数白名单：地址中的页签不在可选范围内时回退到默认页签 */
export const pickTab = <K extends string>(value: string | null | undefined, allowed: readonly K[], fallback: K = allowed[0]): K => (allowed.includes(value as K) ? (value as K) : fallback);

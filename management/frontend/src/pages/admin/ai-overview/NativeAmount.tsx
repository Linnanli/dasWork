import { Tooltip } from 'antd';
import { formatNativeAmount, validNativeAmount } from '../../../utils/nativeAmount';

export default function NativeAmount({ value }: { value: string | null | undefined }) {
  return validNativeAmount(value)
    ? <Tooltip title={`原生返回值：${value}`}><span>{formatNativeAmount(value)}</span></Tooltip>
    : <span>未知</span>;
}

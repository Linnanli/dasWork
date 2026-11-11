# 显式全天分时日期集成补丁 v1

产品运行时默认使用此补丁，来源固定为提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。补丁为初始模型列表为空的 Router 启用费率重载，并在原生分时规则和类型中加入 `off_peak_dates`。

## 规则和职责

`off_peak_pricing.off_peak_dates` 是 1–366 个不重复的 `YYYY-MM-DD` 日期；必须同时声明 `weekday_timezone=UTC` 或 `Asia/Shanghai`。命中的日期全天使用已有分时费率；其他日期继续按原有小时、星期窗口判断。没有该字段时保持原行为。非法日期、缺少时区及重复值直接拒绝。

原生时段仍使用 UTC；日期和星期使用声明的时区。该扩展不自动推断中国节假日、调休日或供应商日历，也不提供“某个周末排除分时价”的反向规则。录入者需给出适用日期和依据；本 profile 只补显式全天日期的表达能力。

Java 和管理端负责输入、校验、来源引用、不可变版本及摘要，费用由 LiteLLM 原生函数计算。镜像构建核对实际安装的日期计价模块和 Router 修复。原生管理表单根据产品镜像合同提供日期字段，并通过原生模型接口保存。

## 构建和核对

```sh
bash management/litellm-runtime/build-image.sh

docker run --rm --network none --entrypoint python \
  daswork/litellm-native-runtime:246c0e12-off-peak-dates-v1 \
  /app/daswork/verify-runtime.py

docker build -f management/litellm-runtime/native-policy-v1/Dockerfile \
  -t daswork/litellm-native-policy:246c0e12-off-peak-dates-v1 \
  management/litellm-runtime/native-policy-v1

# Python 3.11+；仅使用临时源码快照，不修改参考 Git 工作树。
python3 management/litellm-runtime/off-peak-dates-v1/test_patch.py
```

`manifest.json` 固定补丁和三个文件的修改前后 SHA256；安装检查逐项核对实际导入路径、Router、计价模块和类型文件。应用器拒绝 Git 工作树、漂移或部分应用的快照，重复执行只确认结果。镜像清单另记录补丁清单摘要及三个安装文件的内容身份。

禁网原生公式探针和真实 Java/HTTPS/PostgreSQL 联验命令见[测试说明](../../testing/native-source-contract/README.md#显式全天日期)。当次结果见[日期规则报告](../../testing/results/litellm-native-off-peak-dates-20261022.json)。合成费率不代表供应商报价；原企业授权检查保留，构建和局部通过不授予生产资格。

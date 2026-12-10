-- 仅用于新开发数据库；不修改上游初始化文件。
-- 尚未启用的扩展不出现在导航中，源码保留供未来评估。
update sys_menu set visible = '1', status = '1'
where menu_id in (
    1761400000000000006, -- 上游 AI 会话
    1761400000000000117, -- 独立 Admin 监控
    1761400000000000120, -- SnailJob 控制台
    1761400000000000121  -- Snail-AI 控制台
);

-- PRD 首版使用自有账号，不开放注册或社会化登录。
update sys_client set grant_type = 'password'
where client_id = 'e5cd7e4891bf95d1d19206ce24a7b32e';
update sys_config set config_value = 'false'
where config_key = 'sys.account.registerUser';

-- 移除演示对象存储凭据；文件模块在配置实际 S3 存储后使用。
delete from sys_oss_config;


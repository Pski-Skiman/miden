"""启动 MIDEN 本机 HTTP 服务。"""

from miden.service.studio import main


# 客户端可用独立进程启动此入口。HTTP 路由和数据操作分别位于 miden/service/ 与 miden/workspace/。
if __name__ == "__main__":
    main()

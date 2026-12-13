"""兼容命令入口，由 Windows 启动脚本与打包器调用。"""

from miden.desktop.client import main


# 根目录保留供启动脚本及打包器调用的入口。进程和窗口的生命周期在 miden/desktop/。
if __name__ == "__main__":
    main()

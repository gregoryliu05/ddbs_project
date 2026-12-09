#!/usr/bin/env bash
set -eu
export HADOOP_CONF_DIR=/etc/ddbs/hadoop
export HADOOP_HEAPSIZE_MAX=256
if [ "$1" = namenode ]; then
  mkdir -p /data/name
  if [ ! -f /data/name/current/VERSION ]; then
    /opt/hadoop/bin/hdfs namenode -format -nonInteractive
  fi
  exec /opt/hadoop/bin/hdfs namenode
fi
mkdir -p /data/data
export HDFS_DATANODE_OPTS="-Ddfs.datanode.hostname=$(hostname)"
exec /opt/hadoop/bin/hdfs datanode

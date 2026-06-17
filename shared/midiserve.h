#pragma once

#include <stdint.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winsock2.h>
#include <ws2tcpip.h>
typedef SOCKET sock_t;
#define SOCK_INVALID INVALID_SOCKET
#define SOCK_ERROR   SOCKET_ERROR
#define sock_close   closesocket
#define sock_error() WSAGetLastError()
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
typedef int sock_t;
#define SOCK_INVALID (-1)
#define SOCK_ERROR   (-1)
#define sock_close   close
#define sock_error() errno
#endif

#ifndef NDEBUG
#define LOG_DEBUG(fmt, ...) printf(fmt, ##__VA_ARGS__)
#else
#define LOG_DEBUG(fmt, ...) ((void)0)
#endif

typedef struct MidiPacket {
	uint64_t timestamp;
	uint8_t  status;
	uint8_t  data1;
	uint8_t  data2;
	uint8_t  pad[5];
} MidiPacket;

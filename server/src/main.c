#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "midiserve.h"
#include "mongoose.h"

#define HT_IMPLEMENTATION
#include <ht.h>

#define TCP_PORT           "27123"
#define WS_URL             "http://0.0.0.0:27124"
#define MAX_SENDER_CLIENTS 512

typedef struct {
	int room;
} WsConn;

typedef struct SenderClient {
	int    room;
	sock_t socket;
	char   recvBuf[sizeof(MidiPacket)];
	int    recvLen;
} SenderClient;

typedef Ht(int, SenderClient) SenderClientMap;

typedef struct Context {
	sock_t          listenSocket;
	SenderClientMap clients;
	struct mg_mgr   mgr;
} Context;


static int set_nonblocking(sock_t sock) {
#ifdef _WIN32
	u_long mode = 1;
	return ioctlsocket(sock, FIONBIO, &mode) == 0 ? 0 : -1;
#else
	int flags = fcntl(sock, F_GETFL, 0);
	if (flags == -1) return -1;
	return fcntl(sock, F_SETFL, flags | O_NONBLOCK) == 0 ? 0 : -1;
#endif
}

static int would_block(void) {
#ifdef _WIN32
	return sock_error() == WSAEWOULDBLOCK;
#else
	int err = sock_error();
	return err == EAGAIN || err == EWOULDBLOCK;
#endif
}

static int generate_room(SenderClientMap *clients) {
	for (int attempts = 0; attempts < 1000; attempts++) {
		int room = 100000 + rand() % 900000;
		if (!ht_find(clients, room)) return room;
	}
	return -1;
}

static void disconnect_client(Context *ctx, SenderClient *client) {
	printf("client disconnected (room %d)\n", client->room);
	sock_close(client->socket);
	ht_delete(&ctx->clients, client);
}

static void broadcast_packet(Context *ctx, int room, MidiPacket *pkt) {
	for (struct mg_connection *c = ctx->mgr.conns; c != NULL; c = c->next) {
		if (!c->is_websocket || !c->fn_data) continue;
		if (((WsConn *)c->fn_data)->room != room) continue;
		mg_ws_send(c, pkt, sizeof(MidiPacket), WEBSOCKET_OP_BINARY);
	}
}

static void ws_handler(struct mg_connection *c, int ev, void *ev_data) {
	if (ev == MG_EV_HTTP_MSG) {
		struct mg_http_message *hm = (struct mg_http_message *)ev_data;
		char room_str[16] = {0};
		int room = 0;
		if (mg_http_get_var(&hm->query, "room", room_str, sizeof(room_str)) > 0)
			room = atoi(room_str);
		WsConn *ws = (WsConn *)calloc(1, sizeof(WsConn));
		ws->room = room;
		c->fn_data = ws;
		mg_ws_upgrade(c, hm, NULL);
		printf("ws client connected to room %d\n", room);
	} else if (ev == MG_EV_CLOSE && c->fn_data) {
		WsConn *ws = (WsConn *)c->fn_data;
		printf("ws client disconnected (room %d)\n", ws->room);
		free(ws);
		c->fn_data = NULL;
	}
}


int  init(Context *ctx);
int  run(Context *ctx);
void cleanup(Context *ctx);

int main(void) {
	Context ctx = {0};

	if (init(&ctx) != 0) {
		cleanup(&ctx);
		return 1;
	}

	int ret = run(&ctx);

	cleanup(&ctx);
	return ret;
}

int init(Context *ctx) {
	ctx->listenSocket = SOCK_INVALID;

	int res;

#ifdef _WIN32
	WSADATA wsaData = {0};
	if ((res = WSAStartup(MAKEWORD(2, 2), &wsaData)) != 0) {
		printf("WSAStartup failed with %d\n", res);
		return 1;
	}
#endif

	srand((unsigned)time(NULL));

	struct addrinfo hints  = {0};
	struct addrinfo *result = NULL;
	hints.ai_family   = AF_INET;
	hints.ai_socktype = SOCK_STREAM;
	hints.ai_protocol = IPPROTO_TCP;
	hints.ai_flags    = AI_PASSIVE;

	if ((res = getaddrinfo(NULL, TCP_PORT, &hints, &result)) != 0) {
		printf("getaddrinfo failed with error: %d\n", res);
		return 1;
	}

	ctx->listenSocket = socket(result->ai_family, result->ai_socktype, result->ai_protocol);
	if (ctx->listenSocket == SOCK_INVALID) {
		printf("socket failed with error: %d\n", sock_error());
		freeaddrinfo(result);
		return 1;
	}

	if (bind(ctx->listenSocket, result->ai_addr, (socklen_t)result->ai_addrlen) == SOCK_ERROR) {
		printf("bind failed with error: %d\n", sock_error());
		freeaddrinfo(result);
		return 1;
	}
	freeaddrinfo(result);

	mg_mgr_init(&ctx->mgr);
	if (mg_http_listen(&ctx->mgr, WS_URL, ws_handler, NULL) == NULL) {
		printf("mg_http_listen failed\n");
		return 1;
	}

	return 0;
}

int run(Context *ctx) {
	if (listen(ctx->listenSocket, SOMAXCONN) == SOCK_ERROR) {
		printf("listen failed with error: %d\n", sock_error());
		return 1;
	}

	struct sockaddr_in addr;
	socklen_t len = sizeof(addr);
	getsockname(ctx->listenSocket, (struct sockaddr *)&addr, &len);
	printf("tcp listening on port %d\n", ntohs(addr.sin_port));
	printf("ws  listening on port 27124\n");

	for (;;) {
		fd_set readSet;
		FD_ZERO(&readSet);
		FD_SET(ctx->listenSocket, &readSet);

		sock_t maxfd = ctx->listenSocket;
		ht_foreach(client, &ctx->clients) {
			FD_SET(client->socket, &readSet);
			if (client->socket > maxfd)
				maxfd = client->socket;
		}

		struct timeval tv = {0, 1000};
		if (select((int)(maxfd + 1), &readSet, NULL, NULL, &tv) == SOCK_ERROR) {
			printf("select failed with error: %d\n", sock_error());
			return 1;
		}

		if (FD_ISSET(ctx->listenSocket, &readSet)) {
			struct sockaddr_in clientAddr;
			socklen_t clientAddrLen = sizeof(clientAddr);
			sock_t clientSocket = accept(ctx->listenSocket, (struct sockaddr *)&clientAddr, &clientAddrLen);

			if (clientSocket == SOCK_INVALID) {
				printf("accept failed with error: %d\n", sock_error());
			} else if (ctx->clients.count == MAX_SENDER_CLIENTS) {
				char ip[INET_ADDRSTRLEN];
				inet_ntop(AF_INET, &clientAddr.sin_addr, ip, sizeof(ip));
				printf("max clients reached, rejecting %s:%d\n", ip, ntohs(clientAddr.sin_port));
				sock_close(clientSocket);
			} else if (set_nonblocking(clientSocket) != 0) {
				printf("set_nonblocking failed with error: %d\n", sock_error());
				sock_close(clientSocket);
			} else {
				int room = generate_room(&ctx->clients);
				if (room == -1) {
					printf("failed to generate unique room number\n");
					sock_close(clientSocket);
				} else {
					uint32_t roomMsg = (uint32_t)room;
					if (send(clientSocket, (char *)&roomMsg, sizeof(roomMsg), 0) == SOCK_ERROR) {
						printf("send room failed with error: %d\n", sock_error());
						sock_close(clientSocket);
					} else {
						char ip[INET_ADDRSTRLEN];
						inet_ntop(AF_INET, &clientAddr.sin_addr, ip, sizeof(ip));

						SenderClient *client = ht_put(&ctx->clients, room);
						client->socket  = clientSocket;
						client->room    = room;
						client->recvLen = 0;

						printf("client connected: %s:%d -> room %d\n", ip, ntohs(clientAddr.sin_port), room);
					}
				}
			}
		}

		ht_foreach(client, &ctx->clients) {
			if (!FD_ISSET(client->socket, &readSet)) continue;

			char *buf   = client->recvBuf + client->recvLen;
			int   space = (int)sizeof(MidiPacket) - client->recvLen;
			int   n     = recv(client->socket, buf, space, 0);

			if (n > 0) {
				client->recvLen += n;
				if (client->recvLen == (int)sizeof(MidiPacket)) {
					MidiPacket *packet = (MidiPacket *)client->recvBuf;
					LOG_DEBUG("midi packet (room %d): ts=%llu status=0x%02x data=[0x%02x, 0x%02x]\n",
						client->room, (unsigned long long)packet->timestamp,
						packet->status, packet->data1, packet->data2);
					broadcast_packet(ctx, client->room, packet);
					client->recvLen = 0;
				}
			} else if (n == 0 || !would_block()) {
				if (n == SOCK_ERROR)
					printf("recv error on room %d: %d\n", client->room, sock_error());
				disconnect_client(ctx, client);
			}
		}

		mg_mgr_poll(&ctx->mgr, 0);
	}

	return 0;
}

void cleanup(Context *ctx) {
	ht_foreach(client, &ctx->clients)
		sock_close(client->socket);
	ht_free(&ctx->clients);
	mg_mgr_free(&ctx->mgr);
	if (ctx->listenSocket != SOCK_INVALID)
		sock_close(ctx->listenSocket);
#ifdef _WIN32
	WSACleanup();
#endif
}

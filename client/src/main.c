#include <stdio.h>
#include "midiserve.h"
#include "midi.h"

#define DEFAULT_HOST "127.0.0.1"
#define DEFAULT_PORT "27123"

typedef struct Context {
	sock_t   socket;
	uint32_t room;
	MidiDev *midi;
} Context;


static int send_packet(sock_t sock, MidiPacket *packet) {
	char *buf  = (char *)packet;
	int   sent = 0;
	while (sent < (int)sizeof(MidiPacket)) {
		int n = send(sock, buf + sent, (int)sizeof(MidiPacket) - sent, 0);
		if (n == SOCK_ERROR) {
			printf("send failed with error: %d\n", sock_error());
			return -1;
		}
		sent += n;
	}
	return 0;
}

int  init(Context *ctx);
int  run(Context *ctx);
void cleanup(Context *ctx);

int main(void) {
	Context ctx = { 0 };

	if (init(&ctx) != 0) {
		cleanup(&ctx);
		return 1;
	}

	int ret = run(&ctx);

	cleanup(&ctx);

	return ret;
}

int init(Context *ctx) {
	ctx->socket = SOCK_INVALID;

	int res;

#ifdef _WIN32
	WSADATA wsaData = {0};
	if ((res = WSAStartup(MAKEWORD(2, 2), &wsaData)) != 0) {
		printf("WSAStartup failed with %d\n", res);
		return 1;
	}
#endif

	int numDevs = midi_num_devs();
	printf("%d midi device(s) found\n", numDevs);
	if (numDevs > 0) {
		printf("device 0:\n");
		midi_print_info(0);
	}

	struct addrinfo hints  = { 0 };
	struct addrinfo *result = NULL;

	hints.ai_family   = AF_INET;
	hints.ai_socktype = SOCK_STREAM;
	hints.ai_protocol = IPPROTO_TCP;

	if ((res = getaddrinfo(DEFAULT_HOST, DEFAULT_PORT, &hints, &result)) != 0) {
		printf("getaddrinfo failed with error: %d\n", res);
		return 1;
	}

	ctx->socket = socket(result->ai_family, result->ai_socktype, result->ai_protocol);
	if (ctx->socket == SOCK_INVALID) {
		printf("socket failed with error: %d\n", sock_error());
		freeaddrinfo(result);
		return 1;
	}

	if (connect(ctx->socket, result->ai_addr, (socklen_t)result->ai_addrlen) == SOCK_ERROR) {
		printf("connect failed with error: %d\n", sock_error());
		freeaddrinfo(result);
		return 1;
	}

	freeaddrinfo(result);

	printf("connected to %s:%s\n", DEFAULT_HOST, DEFAULT_PORT);

	if (numDevs > 0) {
		ctx->midi = midi_open(0);
		if (!ctx->midi) {
			printf("failed to open midi device\n");
			return 1;
		}
		printf("listening on midi device 0\n");
	}

	return 0;
}

int run(Context *ctx) {
	char *rbuf     = (char *)&ctx->room;
	int   received = 0;
	while (received < (int)sizeof(ctx->room)) {
		int n = recv(ctx->socket, rbuf + received, (int)sizeof(ctx->room) - received, 0);
		if (n <= 0) {
			printf("failed to receive room id\n");
			return 1;
		}
		received += n;
	}
	printf("assigned room %u\n", ctx->room);

	if (ctx->midi) {
		printf("forwarding midi input to server\n");
		for (;;) {
			MidiPacket packet;
			while (midi_poll(ctx->midi, &packet)) {
				LOG_DEBUG("midi: ts=%llu status=0x%02x data=[0x%02x, 0x%02x]\n",
					(unsigned long long)packet.timestamp,
					packet.status, packet.data1, packet.data2);
				if (send_packet(ctx->socket, &packet) != 0)
					return 1;
			}
			midi_wait(ctx->midi, 1);
		}
	}

	// no midi device: send a single test packet
	MidiPacket packet = { 0 };
	packet.timestamp  = 0;
	packet.status     = 0x90;
	packet.data1      = 60;
	packet.data2      = 100;

	printf("no midi device, sending test packet: status=0x%02x data=[0x%02x, 0x%02x]\n",
		packet.status, packet.data1, packet.data2);

	return send_packet(ctx->socket, &packet);
}

void cleanup(Context *ctx) {
	midi_close(ctx->midi);
	if (ctx->socket != SOCK_INVALID)
		sock_close(ctx->socket);
#ifdef _WIN32
	WSACleanup();
#endif
}

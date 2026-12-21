/* Phase-0 compile probe: links against the device's InkView ABI (build-time
   link only, per the sysroot recipe license conditions). */
#include <inkview.h>

static iv_handler handler_ref;

static int
probe_handler(int type, int par1, int par2)
{
	(void)par2;
	if (type == EVT_EXIT)
		return 1;
	handler_ref = NULL;
	return par1;
}

int
main(void)
{
	PrepareForLoop(probe_handler);
	ProcessEventLoop();
	iv_handler h = GetEventHandler();
	return (int)(h != NULL) * 0;
}

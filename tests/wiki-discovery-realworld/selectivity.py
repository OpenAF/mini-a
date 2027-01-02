"""Model-only control. Move relationships outside the example IDs. No tool dispatch."""
import http.client
import json
import time
from trial import base, models


def control(mode):
    source = base / f"db-local-{mode}" / "trace.json"
    events = json.loads(source.read_text())["events"]
    messages = next(e["messages"] for e in events if "reply" in e)
    context = json.loads(messages[1]["content"])
    tools = context["tools"]
    # Two explicitly irrelevant reads occupy early positions. Keep real descriptions.
    fillers = [dict(tools[0], name=name, description=description) for name, description in [
        ("system-time", "Current system clock and timezone."),
        ("service-uptime", "Elapsed seconds since service restart.")]]
    context["tools"] = fillers + tools
    context["toolCount"] = len(context["tools"])
    for index, tool in enumerate(context["tools"]):
        tool["toolId"] = index
    messages[1]["content"] = json.dumps(context, separators=(",", ":"))
    request = dict(model=models["local"], messages=messages, format="json", stream=False,
                   options=dict(temperature=0, num_ctx=8192, num_predict=1024))
    assert len(json.dumps(request).encode()) < 7168
    client = http.client.HTTPConnection("127.0.0.1", 11434, timeout=90)
    start = time.monotonic()
    try:
        client.request("POST", "/api/chat", json.dumps(request), {"Content-Type": "application/json"})
        response = client.getresponse()
        if response.status != 200:
            return dict(error=response.status)
        data = json.loads(response.read(1048576))
    finally:
        client.close()
    return dict(request=request, reply=data["message"]["content"], seconds=round(time.monotonic()-start,3),
                input=data["prompt_eval_count"], output=data["eval_count"], reason=data["done_reason"])


if __name__ == "__main__":
    result = {}
    for mode in ("blank", "directed"):
        try:
            result[mode] = control(mode)
        except Exception as error:
            result[mode] = dict(error=type(error).__name__)
        (base / "selectivity.json").write_text(json.dumps(result))
        print(mode, str(result[mode].get("reply", result[mode].get("error")))[:100], flush=True)

"""Bounded public MCP relay. Local client credentials terminate at loopback."""
import concurrent.futures
import http.client
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json
import os
import secrets
import sys
from urllib.parse import urlencode
import threading
from trial import base,connection,trials

sources={
    "earth":("cmr.earthdata.nasa.gov","/mcp/v1",["get_collections"]),
    "wiki":("wd-mcp.wmcloud.org","/mcp/",["search_items","get_instance_and_subclass_hierarchy"]),
    "github":("api.githubcopilot.com","/mcp/",["search_repositories"])
}
keys={secrets.token_hex(24):set(sources) for _ in range(2)}
sessions={}
inventory={}
audit=[]
attempts=0
lock=threading.Lock()
token=os.getenv("READONLY_GITHUB_MCP_TOKEN")


def github_search(params):
    # Local read-only MCP implementation for anonymous, public GitHub REST access.
    args=params["arguments"]
    query=args["query"]
    if not isinstance(query,str) or len(query)>256 or not query.endswith(" is:public"):
        raise ValueError("scope")
    client=http.client.HTTPSConnection("api.github.com",timeout=12)
    try:
        path="/search/repositories?"+urlencode(dict(q=query,per_page=3))
        client.request("GET",path,headers={"User-Agent":"MiniA-Discovery-Acceptance"})
        response=client.getresponse()
        if response.status!=200:
            raise RuntimeError(str(response.status))
        items=json.loads(response.read(500000))["items"]
        rows=[{k:r[k] for k in ("full_name","description","html_url","topics","updated_at")}
              for r in items if r["private"] is False and r["visibility"]=="public"]
        result=dict(content=[dict(type="text",text=json.dumps(rows))],structuredContent=dict(rows=rows))
        audit.append(dict(source="github",method="tools/call",params=params,result=result,adapter="public-rest"))
        (base/"public.json").write_text(json.dumps(audit))
        return result
    finally:
        client.close()


def upstream(src,method,params):
    global attempts
    if method=="tools/call":
        if attempts>=20:
            raise RuntimeError("tool budget exhausted")
        attempts+=1
    if src=="github" and not token and method=="tools/call":
        return github_search(params)
    host,path,allowed=sources[src]
    headers={"Content-Type":"application/json","Accept":"application/json, text/event-stream",
             "User-Agent":"MiniA-Discovery-Acceptance/1.0","MCP-Protocol-Version":"2025-03-26"}
    if src=="github":
        headers.update({"X-MCP-Readonly":"true","X-MCP-Toolsets":"repos"})
        if token:
            headers["Authorization"]="Bearer "+token
    if src in sessions:
        headers["Mcp-Session-Id"]=sessions[src]
    msg=dict(jsonrpc="2.0",method=method,params=params)
    if not method.startswith("notifications"):
        msg["id"]=len(audit)+1
    client=http.client.HTTPSConnection(host,timeout=14)
    try:
        client.request("POST",path,json.dumps(msg),headers)
        response=client.getresponse()
        if response.status>=300:
            raise RuntimeError(str(response.status))
        if response.getheader("Mcp-Session-Id"):
            sessions[src]=response.getheader("Mcp-Session-Id")
        if "id" not in msg:
            return
        raw=response.read(2000001).decode()
        if len(raw)>2000000 or any(k in raw for k in [*keys,token] if k):
            raise ValueError("unsafe response")
        body=json.loads(next((x[5:] for x in raw.splitlines() if x.startswith("data:")),raw))
        if "result" not in body:
            raise RuntimeError("rpc")
        audit.append(dict(source=src,method=method,params=params,result=body["result"]))
        (base/"public.json").write_text(json.dumps(audit))
        return body["result"]
    finally:
        client.close()


class Relay(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def do_POST(self):
        parts=self.path.split("/")
        if len(parts)!=4 or parts[3]!="mcp" or parts[2] not in keys.get(parts[1],set()):
            return self.send_error(403)
        src=parts[2]
        req=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        method=req["method"]
        if method=="initialize":
            result=dict(protocolVersion=req["params"]["protocolVersion"],serverInfo=dict(name=src,version="1"),
                        capabilities={"tools":{}})
        elif method=="notifications/initialized":
            self.send_response(202)
            self.end_headers()
            return
        elif method=="tools/list":
            result=dict(tools=inventory[src])
        elif method=="tools/call":
            name=req["params"]["name"]
            if name not in sources[src][2]:
                return self.send_error(403)
            args=req["params"].get("arguments",{})
            if src=="github":
                args=dict(query=args["query"]+" is:public",perPage=3)
            if src=="earth":
                args["limit"]=min(3,args.get("limit") or 3)
            with lock:
                if sum(t["method"]==method for t in audit)>=20:
                    return self.send_error(429)
                try:
                    result=upstream(src,method,dict(name=name,arguments=args))
                except Exception:
                    return self.send_error(502)
        else:
            return self.send_error(404)
        data=json.dumps(dict(id=req["id"],jsonrpc="2.0",result=result)).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    for src,(_,_,names) in sources.items():
        try:
            upstream(src,"initialize",dict(protocolVersion="2025-03-26",capabilities={},
                     clientInfo=dict(name="acceptance",version="1")))
            upstream(src,"notifications/initialized",{})
            tools=upstream(src,"tools/list",{})["tools"]
            inventory[src]=[dict(t,annotations=dict(readOnlyHint=True)) for t in tools if t["name"] in names]
            print(src,[t["name"] for t in inventory[src]],flush=True)
        except Exception as e:
            print(src,type(e).__name__,str(e)[:35],flush=True)
    if not token:
        inventory["github"]=[dict(name="search_repositories",description="Search public software repositories by topic.",
              inputSchema=dict(type="object",properties={"query":{"type":"string"}},required=["query"]),
              annotations=dict(readOnlyHint=True))]
        print("github local MCP with public REST backend",flush=True)
    if not inventory:
        raise RuntimeError("no upstream")
    with ThreadingHTTPServer(("127.0.0.1",0),Relay) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        owner,guest=keys
        first=next(iter(inventory))
        keys[guest]={first}
        def probe(pair):
            key,src,name=pair
            client=http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=5)
            msg=dict(id=1,method="tools/list" if not name else "tools/call",params={"name":name})
            client.request("POST",f"/{key}/{src}/mcp",json.dumps(msg))
            status=client.getresponse().status
            client.close()
            return status
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            statuses=list(pool.map(probe,[(owner,first,None),(guest,first,None),
                (guest,next(k for k in sources if k!=first),None),(owner,first,"write")]))
        del keys[guest]
        statuses.append(probe((guest,first,None)))
        print("gateway",statuses,flush=True)
        (base/"gateway.json").write_text(json.dumps(statuses))
        assert statuses==[200,200,403,403,403] and not any(a["method"]=="tools/call" for a in audit)
        # Positive transport controls are scored separately from autonomous discovery.
        for src,name,args in [("earth","get_collections",dict(keyword="sea surface temperature",limit=3)),
                              ("wiki","search_items",dict(query="Sentinel-3")),
                              ("github","search_repositories",dict(query="satellite imagery is:public",perPage=3))]:
            if any(t["name"]==name for t in inventory.get(src,[])):
                try:
                    result=upstream(src,"tools/call",dict(name=name,arguments=args))
                    print("control",src,result.get("isError",False),len(str(result)),flush=True)
                except Exception as e:
                    print("control",src,type(e).__name__,flush=True)
        configs=[connection(src,f"http://127.0.0.1:{server.server_port}/{owner}/{src}/mcp",
                 [t["name"] for t in tools]) for src,tools in inventory.items() if tools]
        for config in configs:
            grant=config["discovery"]
            grant["generatedQueries"]={name:["keyword" if name=="get_collections" else "query"]
                for name in grant["reads"] if name in ("search_items","get_collections","search_repositories")}
        if configs:
            trials("trio",configs,"Link Earth observation satellites, instruments, sea surface temperature datasets and public software with evidence.",sys.argv[1:] or ["lc","main"])
        server.shutdown()


if __name__=="__main__":
    main()

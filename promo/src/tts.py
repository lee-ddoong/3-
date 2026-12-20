import sys, ssl, asyncio, edge_tts.network as n, edge_tts.communicate as c
ctx = ssl.create_default_context(cafile='/root/.ccr/ca-bundle.crt'); n.SSL_CTX = ctx; c.SSL_CTX = ctx
import edge_tts
async def main(voice, rate, text, out, subs=None):
    com = edge_tts.Communicate(text, voice, rate=rate, boundary='WordBoundary')
    sm = edge_tts.SubMaker()
    with open(out, 'wb') as f:
        async for ch in com.stream():
            if ch['type'] == 'audio': f.write(ch['data'])
            elif ch['type'] in ('WordBoundary', 'SentenceBoundary'): sm.feed(ch)
    if subs: open(subs, 'w').write(sm.get_srt())
if __name__ == '__main__':
    asyncio.run(main(*sys.argv[1:6]))

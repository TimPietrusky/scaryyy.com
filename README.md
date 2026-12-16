# scaryyy

Jo just wants to watch TV. You’re the ghost. Can you scare him out of the house?

**[Play scaryyy](https://scaryyy.com/)**

Contains jump scares, sudden loud sounds and graphic horror.

## Run locally

From the repository root, start a static server with Python 3.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

Open [localhost:8080](http://localhost:8080/). The playable build includes all
runtime assets and needs no API keys.

## How it works

Blender Cycles renders the living room offline. WebGL2 draws the characters and
moving objects in real time, using the room’s depth and lighting data.

The [site directory](site/) contains the playable build. The [production scripts](scripts/proof/)
document parts of the asset pipeline. Some require external tools, source files
or paid services. Running them is optional.

## Rights

See [rights and permissions](LICENSE.md) and [third-party notices](THIRD_PARTY.md).

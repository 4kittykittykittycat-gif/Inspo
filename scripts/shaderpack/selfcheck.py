"""Run the shader pack translator tests without a game installation or a GPU."""
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


def main():
    here = Path(__file__).resolve().parent
    src = here.parents[1] / "target_teavm_263/src/main/java/net/minecraft/client/web/shaderpack"
    sources = [*src.glob("Glsl*.java"), *src.glob("Pack*.java"), src / "ShaderPack.java"]
    with TemporaryDirectory() as classes:
        subprocess.run(["javac", "-proc:none", "-d", classes, *sources,
                        here / "ShaderPackSelfCheck.java"], check=True)
        subprocess.run(["java", "-cp", classes, "net.minecraft.client.web.shaderpack.ShaderPackSelfCheck"],
                       check=True)


if __name__ == "__main__":
    main()

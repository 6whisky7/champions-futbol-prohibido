import bpy,math,os,random
from mathutils import Vector
D=os.path.abspath('entrega')+'/'
bpy.ops.wm.open_mainfile(filepath=D+'CFP-V04.blend')
S=bpy.context.scene;R=S.render;M=bpy.data.collections['CFP V04 · Orfebrería']
p=bpy.context.preferences.addons['cycles'].preferences;p.compute_device_type='OPTIX';p.refresh_devices()
for d in p.devices:d.use=d.type=='OPTIX'
S.cycles.device='GPU';S.cycles.samples=18;S.cycles.use_denoising=True
R.film_transparent=True;R.image_settings.color_mode='RGBA';bpy.data.objects['Suelo_estudio_oscuro'].hide_render=True
bpy.context.preferences.filepaths.save_version=0
def shot(n,z,h,w,r,ang=0):
 cam=S.camera;cam.data.type='ORTHO';cam.data.ortho_scale=h*max(1,w/r);a=math.radians(ang)
 cam.location=(24*math.sin(a),-24*math.cos(a),z+.7);cam.rotation_euler=(Vector((0,0,z))-cam.location).to_track_quat('-Z','Y').to_euler()
 R.resolution_x=w;R.resolution_y=r;R.filepath=D+n+'.png';bpy.ops.render.render(write_still=True)

def material(name,color,rough=.4):
 m=bpy.data.materials.new(name);m.use_nodes=True;node=m.node_tree.nodes.get('Principled BSDF');node.inputs[0].default_value=(*color,1);node.inputs['Roughness'].default_value=rough;return m
ink=material('Carbón',(.009,.006,.014));white=material('Marfil',(.95,.92,.88));red=material('Lengua',(.75,.06,.075));kit=material('Canal camiseta',(.01,.68,.012));alt=material('Canal vivos',(.006,.045,.86))
def joint(name,origin,parent=None):
 o=bpy.data.objects.new(name,None);C.objects.link(o);o.location=origin;o.empty_display_size=.2
 if parent:o.parent=parent;o.matrix_parent_inverse=parent.matrix_world.inverted()
 bpy.context.view_layer.update();return o
def box(name,loc,dims,m,r=.06,ang=0,parent=None,ball=False):
 if ball:bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=12,location=loc)
 else:bpy.ops.mesh.primitive_cube_add(location=loc)
 o=bpy.context.object
 for c in list(o.users_collection):c.objects.unlink(o)
 C.objects.link(o);o.name=name;o.dimensions=dims;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.rotation_euler.y=ang
 o.data.materials.append(m)
 if not ball:
  b=o.modifiers.new('Costura redonda','BEVEL');b.width=r;b.segments=4;o.modifiers.new('Normal','WEIGHTED_NORMAL')
 else:bpy.ops.object.shade_smooth()
 if parent:o.parent=parent;o.matrix_parent_inverse=parent.matrix_world.inverted()
 return o
def limb(name,a,b,w,m,par):
 v=Vector(b)-Vector(a);o=box(name,(Vector(a)+Vector(b))/2,(w,w,v.length+.26),m,.17,parent=par)
 o.rotation_euler=v.to_track_quat('Z','Y').to_euler()
def light(n,pos,energy,color):
 d=bpy.data.lights.new(n,'AREA');d.energy=energy;d.color=color;d.size=6;o=bpy.data.objects.new(n,d);S.collection.objects.link(o);o.location=pos;o.rotation_euler=(Vector((0,0,-3))-o.location).to_track_quat('-Z','Y').to_euler()
light('Tribuna',(-4,-7,-1),850,(1,.85,.69));light('Flash',(4,-7,-2),570,(.8,.91,1));light('Perfil',(1,3,-2),1350,(1,.76,.43))
import sys
for j in range(3 if 'trio' in sys.argv else 10):
 C=bpy.data.collections.new('Atleta '+str(j));S.collection.children.link(C)
 skin=material('Piel '+str(j),[(.95,.45,.17),(.8,.31,.09),(.52,.19,.07),(.95,.58,.29),(.29,.09,.04),(.9,.46,.25),(.57,.22,.1)][j%7])
 hair=material('Cabello '+str(j),[(.026,.016,.014),(.86,.39,.025),(.10,.032,.01),(.72,.66,.54),(.025,.011,.007),(.42,.083,.012),(.035,.02,.008)][j%7],.43)
 root=joint('Pelvis',(0,0,-6));head=joint('Cabeza',(0,0,-2.52),root)
 box('Camiseta',(0,.12,-5.64),(3.56,1.91,3.56),kit,.25,parent=root)
 for k in [-1,1]:
  box('Panel',(1.46*k,-.836,-5.65),(.46,.047,3.26),alt,.025,parent=root)
  box('Ribete',(.44*k,-.88,-4.24),(1.16,.07,.18),alt,.03,-.56*k,root)
  box('Pantalón',(.9*k,.12,-8.39),(1.76,1.88,2.4),ink,.15,parent=root)
 box('Rostro',(0,-.04,-2.59),(2.72,2.25,2.69),skin,.43,parent=head)
 for k in [-1,1]:
  x=k*.56+[0,.047,-.049][j%3]
  box('Ojo',(x,-1.182,-2.54),(.21,.096,.39+.045*(j%3) if j!=4 else .15),ink,.05,-k*.09,head,True)
  box('Destello',(x-.03,-1.233,-2.46),(.072,.037,.078),white,.01,parent=head,ball=True)
  box('Ceja',(x,-1.165,-2.18+.045*k*(j%3-1)),(.61,.089,.145),ink,.04,-k*(.14 if j%3 else -.09),head)
 # One continuous, filled Bézier contour per lip, tooth band and tongue.
 def curve(n,y,m,coords):
  d=bpy.data.curves.new(n,'CURVE');d.dimensions='2D';d.fill_mode='BOTH';d.resolution_u=16;d.extrude=.012;d.bevel_depth=.009;d.bevel_resolution=3
  sp=d.splines.new('BEZIER');sp.bezier_points.add(len(coords)-1);sp.use_cyclic_u=True
  for p,(x,z) in zip(sp.bezier_points,coords):
   p.co=(x,z,0);p.handle_left_type=p.handle_right_type='AUTO'
  o=bpy.data.objects.new(n,d);C.objects.link(o);d.materials.append(m)
  o.location=(0,y,-3.09);o.rotation_euler.x=math.pi/2;o.parent=head;o.matrix_parent_inverse=head.matrix_world.inverted()
 width=[.59,.64,.39,.54,.56,.48,.6,.47,.53,.61][j]
 height=[.46,.21,.39,.33,.25,.38,.22,.34,.26,.43][j]
 def arc(n,y,m,w,high,low):
  curve(n,y,m,[(w*t,(high if i<5 else low)+.12*t*t+(.026 if j%2 else -.025)*t) for i,t in enumerate([-.98,-.61,0,.61,.98,.86,0,-.86])])
 arc('Sonrisa',-1.183,ink,width,.066,-height)
 arc('Esmalte',-1.219,white,width*.84,.006,-min(.139,height*.61))
 if height>.30:curve('Lengua',-1.223,red,[(-width*.46,-height+.085),(0,-height+.131),(width*.5,-height+.085),(0,-height+.036)])
 box('Cabello',(0,.02,-1.39),(2.94,2.33,.85),hair,.33,parent=head)
 rng=random.Random(j)
 for k in range(12):
  x=(k%6-2.5)*.47;z=-1.38+(.35 if k>5 else 0)+rng.uniform(-.13,.13)
  box('Mechón',(x,-.94 if k<6 else -.25,z),(.65,.86,rng.uniform(.69,1.23)),hair,.235,(-1 if j%2 else 1)*rng.uniform(.18,.85),head,j in [4,6,8])
 if j in [0,3,6]:box('Cinta',(0,-.08,-1.87),(2.85,2.33,.27),ink if j==0 else alt,.1,parent=head)
 if j in [5,8]:box('Visera',(0,-1.25,-1.83),(2.9,1.29,.15),alt,.06,parent=head)
 head.rotation_euler.y=[.02,.16,-.083,.08,-.16,.12,-.1][j%7]
 for k in [-1,1]:
  a=(1.68*k,.08,-4.62);raised=not j or k==(-1 if j%2 else 1) or j in [6,9]
  b=((2.94 if not j else 3.15-.17*(j%3))*k,-.11,-2.69+.11*(j%3)) if raised else (2.37*k,.04,-6.45)
  t=(1.6*k,-.63,-.35) if not j else ((3.37-.43*(j%3))*k,-.52,-.43-.24*(j%3)) if raised else ((1.18+.19*(j%3))*k,-1.2,-6.85+.53*(j%2))
  sh=joint('Hombro',a,root);el=joint('Codo',b,sh);hand=joint('Palma',t,el)
  axis=(Vector(t)-Vector(b)).normalized()
  limb('Manga',a,Vector(a).lerp(Vector(b),.91),1.38,kit,sh)
  limb('Banda',Vector(a).lerp(Vector(b),.76),Vector(b)+axis*.12,1.44,alt,sh)
  limb('Puño tejido',Vector(b)+axis*.03,Vector(b)+axis*.275,1.34,alt,sh)
  limb('Brazo',Vector(b)+axis*.34,t,1.09,skin,el)
  box('Mano',t,(1.21,1.33,.74 if not j else 1.13),skin,.21,parent=hand)
  if not j:
   joint('Ancla de apoyo '+str(k),(k*1.52,-.69,.02),hand)
   for f in range(4):
    x=1.13+.246*f;y=-math.sqrt(2.08**2-x*x)
    box('Dedo',(x*k,y,-.055),(.244,.34,.565),skin,.128,-k*.13,hand)
   box('Pulgar',(2.034*k,-.28,.095),(.4,.61,.69),skin,.17,-k*.18,hand)
  else:
   for f in range(4):box('Nudillo',(t[0]+(f-1.5)*.258,t[1]-.62,t[2]+.13),(.273,.34,.61),skin,.11,parent=hand)
   box('Pulgar',(t[0]-k*.34,t[1]-.7,t[2]-.21),(.62,.4,.33),skin,.13,-k*.44,hand)
  hand.rotation_euler.y=k*.038 if not j else math.atan2(axis.x,axis.z if raised else -axis.z)*.63
 bpy.context.view_layer.update()
 if not j:
  shot('agarre',.01,2.7,1400,720);shot('oblicua',.01,3.55,1400,810,45)
  shot('lider',.42,17.75,900,1775)
  M.hide_render=True
 else:shot('jugador'+str(j),-3.7,9.2,810,920)
 C.hide_render=True;C.hide_viewport=True
M.hide_render=False
for j in [0,1,2]:
 c=bpy.data.collections['Atleta '+str(j)];c.hide_render=False;c.hide_viewport=False
 bpy.context.view_layer.update()
 if j:c.objects[0].location+=Vector(((-1 if j==1 else 1)*5.16,1.6,-.14))
shot('plantel',.35,18.7,1240,1240)
bpy.ops.wm.save_as_mainfile(filepath=D+'Celebracion-v9.blend')

